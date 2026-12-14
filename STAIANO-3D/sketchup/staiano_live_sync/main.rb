require 'sketchup.rb'
require 'socket'
require 'json'
require 'securerandom'
require 'digest'
require 'timeout'
require_relative 'ducts'
require_relative 'walls'

module StaianoLiveSync
  PORT = 28484
  DICT = 'staiano_live_sync_v1'
  ORIGIN = 'http://127.0.0.1:3015'
  @mutex = Mutex.new
  @incoming = nil
  @edits = []
  @duct_edits = []
  @duct_colors = []
  @wall_edits = []
  @error = nil
  @active_scenario = :unset

  def self.response(client, code, body, origin = nil)
    data = JSON.generate(body)
    headers = "HTTP/1.1 #{code}\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nContent-Length: #{data.bytesize}\r\nConnection: close\r\n"
    if origin == (@origin || ORIGIN)
      headers += "Access-Control-Allow-Origin: #{origin}\r\nAccess-Control-Allow-Headers: Authorization, Content-Type, X-Staiano-Client\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Private-Network: true\r\nVary: Origin\r\n"
    end
    client.write(headers + "\r\n" + data)
  end

  def self.serve(client)
    Timeout.timeout(2) do
      line = client.gets("\n", 4096)
      return unless line
      method, path, = line.split(' ')
      headers = {}
      size = line.bytesize
      while (line = client.gets("\n", 4096)) && line != "\r\n"
        size += line.bytesize
        raise 'header too large' if size > 16384
        k, v = line.split(':', 2)
        headers[k.to_s.downcase] = v.to_s.strip
      end
      origin = headers['origin']
      return response(client, '403 Forbidden', { error: 'Origine non consentita' }, origin) unless origin == (@origin || ORIGIN)
      return response(client, '200 OK', {}, origin) if method == 'OPTIONS' && path == '/sync'
      return response(client, '401 Unauthorized', { error: 'Codice non valido' }, origin) unless headers['authorization'] == "Bearer #{@token}"
      client_id = headers['x-staiano-client']
      return response(client, '400 Bad Request', { error: 'Client non valido' }, origin) unless client_id && client_id.match?(/\A[a-f0-9-]{36}\z/)
      accepted = @mutex.synchronize do
        @client_id ||= client_id
        @client_id == client_id
      end
      return response(client, '409 Conflict', { error: 'Live Sync gia collegato a un altra scheda' }, origin) unless accepted
      if method == 'GET' && path == '/sync' 
        state = @mutex.synchronize { { projectId: @project_id, edits: @edits, ductEdits: @duct_edits, ductColors: @duct_colors, wallEdits: @wall_edits, error: @error } }
        response(client, '200 OK', state, origin)
      elsif method == 'POST' && path == '/sync'
        length = Integer(headers['content-length'] || '0')
        raise 'request too large' unless length.between?(1, 1_000_000)
        body = JSON.parse(client.read(length))
        raise 'invalid snapshot' unless body.is_a?(Hash) && body['projectId'].is_a?(String) && body['units'].is_a?(Array) && body['units'].length <= 1000 && (body['walls'].nil? || (body['walls'].is_a?(Array) && body['walls'].length <= 1000))
        @mutex.synchronize { @incoming = body }
        response(client, '200 OK', { ok: true }, origin)
      else
        response(client, '404 Not Found', {}, origin)
      end
    end
  rescue StandardError
    # Malformed requests are dropped without exposing implementation details.
  ensure
    client.close rescue nil
  end

  # Origine valida: solo schema://host[:porta], senza path ne' trailing
  # slash, porta entro 1..65535. Host: hostname/IPv4 (underscore incluso,
  # come si copia dalla barra indirizzi) o IPv6 letterale tra [].
  # Pure: testabile senza avviare il bridge.
  def self.valid_origin?(origin)
    return false unless origin.is_a?(String)
    match = origin.match(/\Ahttps?:\/\/(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9.\-_]+)(?::([1-9][0-9]{0,4}))?\z/)
    return false unless match
    match[2].nil? || match[2].to_i <= 65535
  end

  def self.start
    return UI.messagebox('Live Sync è già attivo.') if @server
    @token = SecureRandom.hex(24)
    result = UI.inputbox(["Copia il codice in Staiano (geometria schematica):", "Origine di Staiano:"], [@token, ORIGIN], "Staiano Live Sync sperimentale")
    return unless result
    @origin = result[1]
    raise 'Origine non valida.' unless valid_origin?(@origin)
    @server = TCPServer.new('127.0.0.1', PORT)
    server = @server
    @thread = Thread.new do
      loop { serve(server.accept) }
    rescue IOError, Errno::EBADF
      # Socket closed during shutdown.
    end
    @timer = UI.start_timer(1, true) { tick }
  rescue StandardError => e
    stop
    UI.messagebox("Live Sync non avviato: #{e.message}")
  end

  def self.stop
    UI.stop_timer(@timer) if @timer
    @timer = nil
    @server.close if @server
    @server = nil
    @thread = nil
    @origin = nil
    @client_id = nil
    @project_id = nil
    @model = nil
    @known_ids = nil
    @known_duct_ids = nil
    @known_wall_ids = nil
    @active_scenario = :unset
    @mutex.synchronize { @incoming = nil; @edits = []; @duct_edits = []; @duct_colors = []; @wall_edits = []; @error = nil }
  end

  def self.same(a, b)
    a && b && %w[x y z rotation].all? do |key|
      delta = Float(a[key]) - Float(b[key])
      delta = Math.atan2(Math.sin(delta), Math.cos(delta)) if key == 'rotation'
      delta.abs < 0.00001
    end
  rescue ArgumentError, TypeError
    false
  end

  def self.pose(entity)
    t = entity.transformation
    x, y, z = t.xaxis, t.yaxis, t.zaxis
    raise 'Scala, inclinazione o specchio non supportati.' unless (x.length - 1).abs < 0.00001 && (y.length - 1).abs < 0.00001 && (z.length - 1).abs < 0.00001 && x.z.abs < 0.00001 && y.z.abs < 0.00001 && (z.z - 1).abs < 0.00001 && (x.x * y.y - x.y * y.x - 1).abs < 0.00001
    { 'x' => t.origin.x.to_m, 'y' => -t.origin.y.to_m, 'z' => t.origin.z.to_m, 'rotation' => -Math.atan2(x.y, x.x) }
  end

  def self.transform(p)
    Geom::Transformation.translation([Float(p['x']).m, -Float(p['y']).m, Float(p['z']).m]) * Geom::Transformation.rotation(Geom::Point3d.new(0, 0, 0), Geom::Vector3d.new(0, 0, 1), -Float(p['rotation']))
  end

  # A SketchUp entity has one tag: group units by their complete membership
  # set so shared units are represented once, without duplicate editable copies.
  def self.membership_key(unit)
    JSON.generate((unit['scenarioIds'] || []).sort)
  end

  def self.tag_name(project_id, key, scenarios)
    ids = JSON.parse(key)
    labels = ids.map { |id| scenarios.find { |s| s['id'] == id }&.fetch('label', id) || id }
    label = labels.empty? ? (scenarios.empty? ? 'Tutte' : 'Nessuna') : labels.join(' + ')
    "Staiano · #{label[0, 100]} · #{Digest::SHA256.hexdigest(project_id + key)[0, 16]}"
  end

  def self.ensure_tag(model, project_id, key, scenarios, active)
    tag = model.layers.find { |layer| layer.get_attribute(DICT, 'project') == project_id && layer.get_attribute(DICT, 'membership') == key }
    name = tag_name(project_id, key, scenarios)
    collision = model.layers[name]
    raise 'Esiste già un tag con il nome riservato a Staiano.' if collision && collision != tag
    if tag
      tag.name = name if tag.name != name
      return tag
    end
    ids = JSON.parse(key)
    tag = model.layers.add(name)
    tag.set_attribute(DICT, 'project', project_id)
    tag.set_attribute(DICT, 'membership', key)
    tag.visible = scenarios.empty? || (active.nil? || ids.include?(active))
    tag
  end

  def self.color_of(group)
    material = group.material
    raise 'Rimuovere il materiale non è supportato: scegliere un colore pieno.' unless material
    color = material.color
    format('#%02x%02x%02x', color.red, color.green, color.blue)
  end

  def self.set_color(group, color)
    raise 'Colore non valido.' unless color.is_a?(String) && color.match?(/\A#[0-9a-f]{6}\z/i)
    group.material = Sketchup::Color.new(color[1, 2].to_i(16), color[3, 2].to_i(16), color[5, 2].to_i(16))
  end

  def self.make_group(model, unit, project_id)
    group = model.entities.add_group
    group.name = "Staiano · #{unit['name']}"
    group.set_attribute(DICT, 'id', unit['id'])
    group.set_attribute(DICT, 'project', project_id)
    w, d, h = %w[width depth height].map { |k| Float(unit[k]).m }
    raise 'Dimensioni non valide' unless [w, d, h].all? { |n| n > 0 && n < 1000.m }
    face = group.entities.add_face([-w/2,-d/2,-h/2], [w/2,-d/2,-h/2], [w/2,d/2,-h/2], [-w/2,d/2,-h/2])
    raise 'Geometria non valida' unless face
    face.reverse! if face.normal.z < 0
    face.pushpull(h)
    set_color(group, unit['color'] || '#dcdcd7')
    group.set_attribute(DICT, 'base_color', (unit['color'] || '#dcdcd7').downcase)
    group.transformation = transform(unit['pose'])
    group.set_attribute(DICT, 'base', JSON.generate(unit['pose']))
    group.set_attribute(DICT, 'dimensions', JSON.generate(%w[width depth height].map { |k| unit[k] }))
    group.set_attribute(DICT, 'revision', unit['revision'])
    group.set_attribute(DICT, 'locked', !!unit['locked'])
    group
  end

  def self.tick
    return if @mutex.synchronize { @error }
    model = Sketchup.active_model
    raise 'Modello SketchUp cambiato: arrestare e riavviare Live Sync.' if @model && @model != model
    snapshot = @mutex.synchronize { @incoming.tap { @incoming = nil } }
    if snapshot
      raise 'Progetto cambiato: arrestare e riavviare Live Sync.' if @project_id && @project_id != snapshot['projectId']
      @project_id = snapshot['projectId']
      raise 'Modello SketchUp cambiato: arrestare e riavviare Live Sync.' if @model && @model != model
      @model = model
      entities = model.entities.grep(Sketchup::Group).select { |g| g.get_attribute(DICT, 'project') == @project_id && g.get_attribute(DICT, 'kind') != 'duct' && g.get_attribute(DICT, 'kind') != 'wall' }
      ids = entities.map { |g| g.get_attribute(DICT, 'id') }
      raise 'Gruppi Staiano duplicati: interrompere la sincronizzazione.' unless ids.uniq.length == ids.length
      raise 'Un gruppo sincronizzato è stato eliminato in SketchUp.' if @known_ids && (@known_ids - ids).any?
      raise 'Unità eliminata in Staiano: il gruppo SketchUp è stato conservato; disconnettere e risolvere manualmente.' if (ids - snapshot['units'].map { |u| u['id'] }).any?
      scenarios = snapshot['scenarios'] || []
      active = snapshot['activeScenarioId']
      actions = []
      snapshot['units'].each do |unit|
        group = entities.find { |g| g.get_attribute(DICT, 'id') == unit['id'] }
        if group.nil?
          actions << [:create, unit, nil]
        else
          dimensions = JSON.parse(group.get_attribute(DICT, 'dimensions', 'null'))
          expected = %w[width depth height].map { |k| unit[k] }
          raise 'Componente cambiato in Staiano: riavviare con un nuovo modello SketchUp.' unless dimensions == expected && group.get_attribute(DICT, 'revision') == unit['revision']
          actions << [:tag, unit, group] unless group.layer.get_attribute(DICT, 'project') == @project_id && group.layer.get_attribute(DICT, 'membership') == membership_key(unit) && group.layer.name == tag_name(@project_id, membership_key(unit), scenarios)
          base_color = group.get_attribute(DICT, 'base_color', '#dcdcd7')
          current_color = color_of(group)
          incoming_color = (unit['color'] || '#dcdcd7').downcase
          if (current_color == base_color || current_color == incoming_color) && base_color != incoming_color
            actions << [:color, unit, group]
          end
          base = JSON.parse(group.get_attribute(DICT, 'base'))
          current = pose(group)
          # Never overwrite a pending SketchUp edit.
          if (same(current, base) || same(current, unit['pose'])) && !same(base, unit['pose'])
            actions << [:move, unit, group]
          end
        end
      end
      active_changed = @active_scenario != active
      if actions.any? || active_changed
        model.start_operation('Staiano Live Sync', true)
        begin
          actions.each do |action, unit, group|
            if action == :create
              group = make_group(model, unit, @project_id)
              group.layer = ensure_tag(model, @project_id, membership_key(unit), scenarios, active)
            elsif action == :color
              set_color(group, unit['color'])
              group.set_attribute(DICT, 'base_color', unit['color'].downcase)
              group.set_attribute(DICT, 'locked', !!unit['locked'])
            elsif action == :tag
              group.layer = ensure_tag(model, @project_id, membership_key(unit), scenarios, active)
            else
              group.transformation = transform(unit['pose'])
              group.set_attribute(DICT, 'base', JSON.generate(unit['pose']))
              group.set_attribute(DICT, 'locked', !!unit['locked'])
            end
          end
          if active_changed
            model.layers.each do |tag|
              next unless tag.get_attribute(DICT, 'project') == @project_id
              next if tag.get_attribute(DICT, 'wall_tag')
              ids = JSON.parse(tag.get_attribute(DICT, 'membership'))
              tag.visible = scenarios.empty? || active.nil? || ids.include?(active)
            end
          end
          model.commit_operation
          @active_scenario = active
        rescue StandardError
          model.abort_operation
          raise
        end
      end
      sync_ducts(model, snapshot, scenarios, active)
      sync_walls(model, snapshot)
      @known_ids = model.entities.grep(Sketchup::Group).select { |g| g.get_attribute(DICT, 'project') == @project_id && g.get_attribute(DICT, 'kind') != 'duct' && g.get_attribute(DICT, 'kind') != 'wall' }.map { |g| g.get_attribute(DICT, 'id') }
    end
    edits = model.entities.grep(Sketchup::Group).filter_map do |group|
      next unless @project_id && group.get_attribute(DICT, 'project') == @project_id && group.get_attribute(DICT, 'kind') != 'duct' && group.get_attribute(DICT, 'kind') != 'wall'
      next if group.get_attribute(DICT, 'locked')
      base = JSON.parse(group.get_attribute(DICT, 'base'))
      current = pose(group)
      base_color = group.get_attribute(DICT, 'base_color', '#dcdcd7')
      current_color = color_of(group)
      unless same(base, current) && base_color == current_color
        { id: group.get_attribute(DICT, 'id'), baseRevision: group.get_attribute(DICT, 'revision'), base: base, pose: current, baseColor: base_color, color: current_color }
      end
    end
    duct_edits, duct_colors = collect_duct_edits(model)
    wall_edits = collect_wall_edits(model)
    @mutex.synchronize { @edits = edits; @duct_edits = duct_edits; @duct_colors = duct_colors; @wall_edits = wall_edits; @error = nil }
  rescue StandardError => e
    @mutex.synchronize { @error = e.message }
  end

  unless file_loaded?(__FILE__)
    menu = UI.menu('Extensions').add_submenu('Staiano Live Sync')
    menu.add_item('Avvia') { start }
    menu.add_item('Arresta') { stop }
    file_loaded(__FILE__)
  end
end
