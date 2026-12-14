# Straight walls live in top-level identity groups; geometry is locked and
# only the endpoint handle subgroups are editable (same pattern as ducts.rb).
# Curved walls are excluded from the payload and never get a group.
module StaianoLiveSync
  WALL_TAG_NAME = 'Staiano · muri'

  def self.ensure_wall_tag(model, project_id)
    tag = model.layers.find { |layer| layer.get_attribute(DICT, 'project') == project_id && layer.get_attribute(DICT, 'wall_tag') }
    collision = model.layers[WALL_TAG_NAME]
    raise 'Esiste già un tag con il nome riservato ai muri Staiano.' if collision && collision != tag
    if tag
      tag.name = WALL_TAG_NAME if tag.name != WALL_TAG_NAME
      tag.visible = true
      return tag
    end
    tag = model.layers.add(WALL_TAG_NAME)
    tag.set_attribute(DICT, 'project', project_id)
    tag.set_attribute(DICT, 'wall_tag', true)
    tag.visible = true
    tag
  end

  def self.wall_groups(model)
    model.entities.grep(Sketchup::Group).select { |g| g.get_attribute(DICT, 'project') == @project_id && g.get_attribute(DICT, 'kind') == 'wall' }
  end

  def self.same_xy(a, b)
    a && b && %w[x y].all? { |key| (Float(a[key]) - Float(b[key])).abs < 0.00001 }
  rescue ArgumentError, TypeError
    false
  end

  def self.wall_handles(group)
    group.entities.grep(Sketchup::Group).select { |g| !g.get_attribute(DICT, 'wall_endpoint').nil? }
  end

  # Edits for one wall against its stored base snapshot. Locked walls never
  # report edits; at most one endpoint may move per cycle (ducts pattern).
  def self.wall_edits(group, base)
    group_pose = pose(group)
    raise 'Non spostare o ruotare il gruppo muro: modificare le maniglie degli estremi.' unless same(group_pose, { 'x' => 0, 'y' => 0, 'z' => 0, 'rotation' => 0 })
    return [] if base['locked']
    handles = wall_handles(group)
    raise 'Maniglie del muro eliminate o duplicate.' unless handles.length == 2 && handles.map { |h| h.get_attribute(DICT, 'wall_endpoint') }.sort == [0, 1]
    changed = handles.sort_by { |h| h.get_attribute(DICT, 'wall_endpoint') }.each_with_index.filter_map do |handle, index|
      current = pose(handle)
      raise 'Non ruotare la maniglia del muro.' if current['rotation'].abs > 0.00001
      point = { 'x' => current['x'], 'y' => current['y'] }
      base_point = index.zero? ? base['start'] : base['end']
      [index, point] unless same_xy(point, base_point)
    end
    raise 'Spostare una sola estremità del muro alla volta.' if changed.length > 1
    changed.map do |index, point|
      { id: base['id'], index: index, baseRevision: base['revision'], baseStart: { 'x' => base['start']['x'], 'y' => base['start']['y'] },
        baseEnd: { 'x' => base['end']['x'], 'y' => base['end']['y'] }, position: point }
    end
  end

  def self.add_wall_segment(entities, ax, ay, dx, dy, nx, ny, half, s_from, s_to, z_bottom, z_top)
    return if s_to - s_from < 0.0001 || z_top - z_bottom < 0.0001
    corner = lambda do |s, side|
      [(ax + dx * s + nx * side).m, (ay + dy * s + ny * side).m, z_bottom.m]
    end
    face = entities.add_face(corner.call(s_from, half), corner.call(s_to, half), corner.call(s_to, -half), corner.call(s_from, -half))
    raise 'Geometria muro non valida.' unless face
    face.reverse! if face.normal.z < 0
    face.pushpull((z_top - z_bottom).m)
  end

  def self.create_wall(model, wall, project_id, group = nil)
    group ||= model.entities.add_group
    group.name = "Staiano · Muro #{wall['id']}"
    group.set_attribute(DICT, 'project', project_id)
    group.set_attribute(DICT, 'kind', 'wall')
    group.set_attribute(DICT, 'id', wall['id'])
    group.set_attribute(DICT, 'wall_base', JSON.generate(wall))
    group.set_attribute(DICT, 'revision', wall['revision'])
    group.layer = ensure_wall_tag(model, project_id)

    %w[start end].each do |key|
      raise 'Estremità muro non valida.' unless wall[key].is_a?(Hash) && %w[x y z].all? { |k| wall[key][k].is_a?(Numeric) && Float(wall[key][k]).finite? }
    end
    thickness = Float(wall['thicknessM']); height = Float(wall['heightM'])
    raise 'Dimensioni muro non valide.' unless thickness > 0 && thickness < 1000 && height > 0 && height < 1000
    floor_elev = Float(wall['start']['z'])
    ax = Float(wall['start']['x']); ay = -Float(wall['start']['y'])
    bx = Float(wall['end']['x']); by = -Float(wall['end']['y'])
    vx = bx - ax; vy = by - ay
    length = Math.sqrt(vx * vx + vy * vy)
    raise 'Lunghezza muro non valida.' unless length >= 0.05 && length < 10000
    dx = vx / length; dy = vy / length
    nx = -dy; ny = dx
    half = thickness / 2.0
    openings = (wall['openings'] || []).sort_by { |o| Float(o['offsetM']) }
    openings.each do |opening|
      offset = Float(opening['offsetM']); width = Float(opening['widthM']); op_height = Float(opening['heightM']); sill = Float(opening['sillHeightM'] || 0)
      raise 'Apertura non valida nel muro sincronizzato.' unless width > 0 && op_height > 0 && offset >= 0 && sill >= 0 && offset + width <= length + 0.00001 && sill + op_height <= height + 0.00001
    end

    group.entities.grep(Sketchup::Group).each { |sub| sub.locked = false; sub.erase! }
    shape_group = group.entities.add_group
    shape_group.name = 'Geometria muro'
    shape_group.set_attribute(DICT, 'wall_geometry', true)
    cursor = 0.0
    openings.each do |opening|
      offset = Float(opening['offsetM']); width = Float(opening['widthM']); op_height = Float(opening['heightM']); sill = Float(opening['sillHeightM'] || 0)
      add_wall_segment(shape_group.entities, ax, ay, dx, dy, nx, ny, half, cursor, offset, floor_elev, floor_elev + height)
      add_wall_segment(shape_group.entities, ax, ay, dx, dy, nx, ny, half, offset, offset + width, floor_elev, floor_elev + sill)
      add_wall_segment(shape_group.entities, ax, ay, dx, dy, nx, ny, half, offset, offset + width, floor_elev + sill + op_height, floor_elev + height)
      cursor = offset + width
    end
    add_wall_segment(shape_group.entities, ax, ay, dx, dy, nx, ny, half, cursor, length, floor_elev, floor_elev + height)
    shape_group.locked = true

    unless wall['locked']
      %w[start end].each_with_index do |key, index|
        handle = group.entities.add_group
        r = 0.035
        face = handle.entities.add_face([(-r).m, (-r).m, (-r).m], [r.m, (-r).m, (-r).m], [r.m, r.m, (-r).m], [(-r).m, r.m, (-r).m])
        face.pushpull((2 * r).m) if face
        handle.name = index.zero? ? 'Estremità muro inizio' : 'Estremità muro fine'
        handle.set_attribute(DICT, 'wall_endpoint', index)
        point = wall[key]
        handle.transformation = transform({ 'x' => point['x'], 'y' => point['y'], 'z' => point['z'], 'rotation' => 0 })
      end
    end
    group
  end

  # A changed revision rebuilds the wall geometry, unless an unacknowledged
  # SketchUp endpoint edit is pending (three-way merge, like ducts).
  def self.sync_walls(model, snapshot)
    walls = snapshot['walls'] || []
    raise 'Elenco muri non valido.' unless walls.is_a?(Array) && walls.length <= 1000
    groups = wall_groups(model)
    ids = groups.map { |g| g.get_attribute(DICT, 'id') }
    raise 'Muri duplicati in SketchUp.' unless ids.uniq.length == ids.length
    raise 'Un muro sincronizzato è stato eliminato in SketchUp.' if @known_wall_ids && (@known_wall_ids - ids).any?
    raise 'Muro eliminato in Staiano: gruppo conservato, interrompere e risolvere manualmente.' if (ids - walls.map { |w| w['id'] }).any?
    actions = []
    walls.each do |wall|
      group = groups.find { |g| g.get_attribute(DICT, 'id') == wall['id'] }
      if group.nil?
        actions << [:create, wall, nil]
        next
      end
      base = JSON.parse(group.get_attribute(DICT, 'wall_base'))
      edits = wall_edits(group, base)
      acknowledged = edits.empty? || (edits.length == 1 && same_xy(edits[0][:position], edits[0][:index].zero? ? wall['start'] : wall['end']))
      actions << [:replace, wall, group] if wall != base && (edits.empty? || acknowledged)
    end
    if actions.any?
      model.start_operation('Staiano Live Sync muri', true)
      begin
        actions.each { |_action, wall, group| create_wall(model, wall, @project_id, group) }
        model.commit_operation
      rescue StandardError
        model.abort_operation
        raise
      end
    end
    @known_wall_ids = wall_groups(model).map { |g| g.get_attribute(DICT, 'id') }
  end

  def self.collect_wall_edits(model)
    wall_groups(model).flat_map do |group|
      wall_edits(group, JSON.parse(group.get_attribute(DICT, 'wall_base')))
    end
  end
end
