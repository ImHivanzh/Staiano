# Ducts live in top-level groups; only their control-point subgroups are editable.
module StaianoLiveSync
  def self.duct_point(point)
    [Float(point['x']).m, -Float(point['y']).m, Float(point['z']).m]
  end

  def self.same_point(a, b)
    a && b && %w[x y z].all? { |key| (Float(a[key]) - Float(b[key])).abs < 0.00001 }
  rescue ArgumentError, TypeError
    false
  end

  def self.duct_groups(model)
    model.entities.grep(Sketchup::Group).select { |g| g.get_attribute(DICT, 'project') == @project_id && g.get_attribute(DICT, 'kind') == 'duct' }
  end

  def self.duct_handles(group, snapshot)
    handles = group.entities.grep(Sketchup::Group).select { |g| !g.get_attribute(DICT, 'waypoint').nil? }
    raise 'Maniglie del canale eliminate o duplicate.' unless handles.length == snapshot['waypoints'].length && handles.map { |h| h.get_attribute(DICT, 'waypoint') }.sort == (0...handles.length).to_a
    handles.sort_by { |h| h.get_attribute(DICT, 'waypoint') }
  end

  def self.duct_edits(group, snapshot)
    group_pose = pose(group)
    raise 'Non spostare o ruotare il gruppo canale: modificare le maniglie dei punti intermedi.' unless same(group_pose, { 'x' => 0, 'y' => 0, 'z' => 0, 'rotation' => 0 })
    return [[], []] if snapshot['locked']
    handles = duct_handles(group, snapshot)
    changed = handles.each_with_index.filter_map do |handle, index|
      current = pose(handle)
      raise 'Non ruotare la maniglia del canale.' if current['rotation'].abs > 0.00001
      { 'x' => current['x'], 'y' => current['y'], 'z' => current['z'] }.then { |point| [index, point] unless same_point(point, snapshot['waypoints'][index]) }
    end
    raise 'Spostare una sola maniglia per canale alla volta.' if changed.length > 1
    point_edit = changed.map do |index, point|
      { id: snapshot['id'], index: index, baseRevision: snapshot['revision'], baseWaypoints: snapshot['waypoints'], baseEndpoints: [snapshot['points'].first, snapshot['points'].last], position: point }
    end
    color = color_of(group)
    color_edit = color == snapshot['color'].downcase ? [] : [{ id: snapshot['id'], baseColor: snapshot['color'].downcase, color: color }]
    [point_edit, color_edit]
  end

  def self.create_duct(model, duct, project_id, scenarios, active, group = nil)
    group ||= model.entities.add_group
    group.name = "Staiano · #{duct['name']}"
    group.set_attribute(DICT, 'project', project_id)
    group.set_attribute(DICT, 'kind', 'duct')
    group.set_attribute(DICT, 'id', duct['id'])
    group.set_attribute(DICT, 'duct_base', JSON.generate(duct))
    group.layer = ensure_tag(model, project_id, membership_key(duct), scenarios, active)
    set_color(group, duct['color'])
    previous_shapes = group.entities.grep(Sketchup::Group).select { |g| g.get_attribute(DICT, 'duct_geometry') }
    raise 'Geometria canale duplicata.' if previous_shapes.length > 1
    previous_shapes.each { |shape| shape.locked = false; shape.erase! }
    shape_group = group.entities.add_group
    shape_group.set_attribute(DICT, 'duct_geometry', true)
    points = duct['points'].map { |p| duct_point(p) }
    points.each_cons(2) do |a, b|
      direction = [b[0]-a[0], b[1]-a[1], b[2]-a[2]]
      length = Math.sqrt(direction.sum { |v| v*v })
      next if length < 0.000001
      direction.map! { |v| v / length }
      ref = direction[2].abs > 0.95 ? [0,1,0] : [0,0,1]
      side = [direction[1]*ref[2]-direction[2]*ref[1], direction[2]*ref[0]-direction[0]*ref[2], direction[0]*ref[1]-direction[1]*ref[0]]
      side_length = Math.sqrt(side.sum { |v| v*v }); side.map! { |v| v / side_length }
      up = [direction[1]*side[2]-direction[2]*side[1], direction[2]*side[0]-direction[0]*side[2], direction[0]*side[1]-direction[1]*side[0]]
      if duct['shape'] == 'circle'
        radius = Float(duct['diameterM']).m / 2
        profile = (0...12).map { |i| [Math.cos(i*Math::PI/6)*radius, Math.sin(i*Math::PI/6)*radius] }
      else
        w = Float(duct['widthM']).m / 2; h = Float(duct['heightM']).m / 2
        profile = [[-w,-h],[w,-h],[w,h],[-w,h]]
      end
      raise 'Sezione canale non valida.' unless profile.flatten.all? { |v| v.finite? && v.abs < 1000.m }
      ring = ->(center, xy) { 3.times.map { |i| center[i] + side[i]*xy[0] + up[i]*xy[1] } }
      profile.each_index do |i|
        j = (i+1) % profile.length
        shape_group.entities.add_face(ring.call(a,profile[i]), ring.call(a,profile[j]), ring.call(b,profile[j]), ring.call(b,profile[i]))
      end
    end
    handles = group.entities.grep(Sketchup::Group).select { |g| !g.get_attribute(DICT, 'waypoint').nil? }
    raise 'Numero punti del canale cambiato: conservare il modello e riconnettere.' if handles.any? && handles.length != duct['waypoints'].length
    shape_group.locked = true
    duct['waypoints'].each_with_index do |point, index|
      handle = handles.find { |h| h.get_attribute(DICT, 'waypoint') == index }
      if handle.nil?
        handle = group.entities.add_group
        r = 0.035.m
        face = handle.entities.add_face([-r,-r,-r], [r,-r,-r], [r,r,-r], [-r,r,-r])
        face.pushpull(2*r) if face
      end
      handle.name = "Punto canale #{index + 1}"
      handle.set_attribute(DICT, 'waypoint', index)
      handle.transformation = transform(point.merge('rotation' => 0))
    end
    group
  end

  def self.sync_ducts(model, snapshot, scenarios, active)
    ducts = snapshot['ducts'] || []
    raise 'Elenco canali non valido.' unless ducts.is_a?(Array) && ducts.length <= 5000
    groups = duct_groups(model)
    ids = groups.map { |g| g.get_attribute(DICT, 'id') }
    raise 'Canali duplicati in SketchUp.' unless ids.uniq.length == ids.length
    raise 'Un canale sincronizzato è stato eliminato in SketchUp.' if @known_duct_ids && (@known_duct_ids - ids).any?
    raise 'Canale eliminato in Staiano: gruppo conservato, interrompere e risolvere manualmente.' if (ids - ducts.map { |d| d['id'] }).any?
    actions = []
    ducts.each do |duct|
      group = groups.find { |g| g.get_attribute(DICT, 'id') == duct['id'] }
      if group.nil?
        actions << [:create, duct, nil]
        next
      end
      base = JSON.parse(group.get_attribute(DICT, 'duct_base'))
      points, colors = duct_edits(group, base)
      # An unacknowledged local edit is left intact for the three-way merge.
      pending = points.any? || colors.any?
      acknowledged_points = points.empty? || (points.length == 1 && same_point(duct['waypoints'][points[0][:index]], points[0][:position]))
      acknowledged_color = colors.empty? || duct['color'].downcase == colors[0][:color]
      if duct != base && (!pending || (acknowledged_points && acknowledged_color))
        actions << [:replace, duct, group]
      elsif group.layer.get_attribute(DICT, 'membership') != membership_key(duct) || group.layer.name != tag_name(@project_id, membership_key(duct), scenarios)
        actions << [:tag, duct, group]
      end
    end
    if actions.any?
      model.start_operation('Staiano Live Sync canali', true)
      begin
        actions.each do |action, duct, group|
          if action == :tag
            group.layer = ensure_tag(model, @project_id, membership_key(duct), scenarios, active)
          else
            create_duct(model, duct, @project_id, scenarios, active, group)
          end
        end
        model.commit_operation
      rescue StandardError
        model.abort_operation
        raise
      end
    end
    @known_duct_ids = duct_groups(model).map { |g| g.get_attribute(DICT, 'id') }
  end

  def self.collect_duct_edits(model)
    duct_groups(model).each_with_object([[], []]) do |group, result|
      points, colors = duct_edits(group, JSON.parse(group.get_attribute(DICT, 'duct_base')))
      result[0].concat(points); result[1].concat(colors)
    end
  end
end
