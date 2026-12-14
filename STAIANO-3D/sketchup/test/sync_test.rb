require 'minitest/autorun'
require 'json'
$LOADED_FEATURES << 'sketchup.rb'
def file_loaded?(_); true; end
class Numeric
  def m; self; end
  def to_m; self; end
end
Vec = Struct.new(:x, :y, :z) do
  def length; Math.sqrt(x*x+y*y+z*z); end
end
module Geom
  Point3d = Struct.new(:x, :y, :z)
  Vector3d = Struct.new(:x, :y, :z)
  class Transformation
    attr_reader :origin, :xaxis, :yaxis, :zaxis
    def initialize(origin = Vec.new(0,0,0), angle = 0)
      @origin = origin
      @angle = angle
      @xaxis = Vec.new(Math.cos(angle), Math.sin(angle), 0)
      @yaxis = Vec.new(-Math.sin(angle), Math.cos(angle), 0)
      @zaxis = Vec.new(0,0,1)
    end
    def self.translation(p); new(Vec.new(*p)); end
    def self.rotation(point, vector, angle)
      raise ArgumentError, 'rotation point must be the origin' unless point.x == 0 && point.y == 0 && point.z == 0
      raise ArgumentError, 'rotation axis must be Z' unless vector.x == 0 && vector.y == 0 && vector.z == 1
      new(Vec.new(0,0,0), angle)
    end
    def *(other); self.class.new(@origin, Math.atan2(other.xaxis.y, other.xaxis.x)); end
  end
end
class FakeFace
  def normal; Vec.new(0,0,1); end
  def pushpull(_h); end
end
class FakeEntities < Array
  def add_group; Sketchup::Group.new.tap { |g| g.owner = self; self << g }; end
  def add_face(*); FakeFace.new; end
end
module Sketchup
  class Color
    attr_reader :red, :green, :blue
    def initialize(red, green, blue); @red, @green, @blue = red, green, blue; end
    def color; self; end
  end
  class Group
    attr_accessor :name, :material, :transformation, :layer, :owner, :locked
    attr_reader :entities
    def initialize
      @attributes = {}
      @entities = FakeEntities.new
      @transformation = Geom::Transformation.new
      @layer = FakeLayer.new("Untagged")
    end
    def set_attribute(dict, key, value); @attributes[[dict,key]] = value; end
    def get_attribute(dict, key, default=nil); @attributes.fetch([dict,key], default); end
    def erase!; @owner.delete(self); end
  end
  class << self
    attr_accessor :active_model
  end
end
class FakeLayer
  attr_accessor :name, :visible
  def initialize(name); @name = name; @attributes = {}; end
  def set_attribute(dict, key, value); @attributes[[dict,key]] = value; end
  def get_attribute(dict, key, default=nil); @attributes.fetch([dict,key], default); end
end
class FakeLayers < Array
  def [](key); key.is_a?(String) ? find { |tag| tag.name == key } : super; end
  def add(name); FakeLayer.new(name).tap { |tag| self << tag }; end
end
class FakeModel
  attr_reader :entities, :layers
  def initialize; @entities = FakeEntities.new; @layers = FakeLayers.new; end
  def start_operation(*); end
  def commit_operation; end
  def abort_operation; end
end
require_relative '../staiano_live_sync/main'
class SyncTest < Minitest::Test
  def setup
    StaianoLiveSync.stop
    Sketchup.active_model = FakeModel.new
    @unit = { 'id' => 'unit', 'name' => 'Test', 'revision' => 'v1', 'width' => 1.0, 'depth' => 0.3, 'height' => 0.8, 'scenarioIds' => [], 'pose' => { 'x' => 1.0, 'y' => 2.0, 'z' => 0.5, 'rotation' => 0.0 } }
  end
  def push(units, scenarios = [], active = nil)
    StaianoLiveSync.instance_variable_set(:@incoming, { 'projectId' => 'project', 'units' => units, 'scenarios' => scenarios, 'activeScenarioId' => active })
    StaianoLiveSync.tick
  end
  def test_bidirectional_pose_and_echo
    push([@unit])
    group = Sketchup.active_model.entities.first
    refute_nil group
    assert_equal [], StaianoLiveSync.instance_variable_get(:@edits)
    local = @unit['pose'].merge('x' => 3.0)
    group.transformation = StaianoLiveSync.transform(local)
    StaianoLiveSync.tick
    edit = StaianoLiveSync.instance_variable_get(:@edits).first
    assert_equal 3.0, edit[:pose]['x']
    assert_equal @unit['pose'], edit[:base]
    push([@unit.merge('pose' => local)])
    assert_empty StaianoLiveSync.instance_variable_get(:@edits)
  end
  def test_bidirectional_color_and_conflict_preservation
    push([@unit.merge('color' => '#dcdcd7')])
    group = Sketchup.active_model.entities.first
    group.material = Sketchup::Color.new(1, 2, 3)
    StaianoLiveSync.tick
    edit = StaianoLiveSync.instance_variable_get(:@edits).first
    assert_equal '#010203', edit[:color]
    assert_equal '#dcdcd7', edit[:baseColor]
    push([@unit.merge('color' => '#abcdef')])
    assert_equal '#010203', StaianoLiveSync.color_of(group)
    push([@unit.merge('color' => '#010203')])
    assert_empty StaianoLiveSync.instance_variable_get(:@edits)
  end
  def test_remote_removal_stops_without_deleting_group
    push([@unit])
    push([])
    assert_match(/eliminata/, StaianoLiveSync.instance_variable_get(:@error))
    assert_equal 1, Sketchup.active_model.entities.length
  end
  def test_variant_membership_tag_visibility
    scenarios = [{ 'id' => 'a', 'label' => 'Prima' }, { 'id' => 'b', 'label' => 'Seconda' }]
    unit = @unit.merge('scenarioIds' => ['a'])
    push([unit], scenarios, 'a')
    group = Sketchup.active_model.entities.first
    assert_equal true, group.layer.visible
    assert_equal '["a"]', group.layer.get_attribute(StaianoLiveSync::DICT, 'membership')
    push([unit], scenarios, 'b')
    assert_equal false, group.layer.visible
    push([unit], scenarios, 'a')
    assert_equal true, group.layer.visible
    scenarios[0]['label'] = 'Rinominata'
    original_tag = group.layer
    push([unit], scenarios, 'a')
    assert_same original_tag, group.layer
    assert_includes group.layer.name, 'Rinominata'
    assert_equal true, group.layer.visible
  end
  def test_simultaneous_local_change_is_preserved
    push([@unit])
    group = Sketchup.active_model.entities.first
    group.transformation = StaianoLiveSync.transform(@unit['pose'].merge('x' => 3.0))
    push([@unit.merge('pose' => @unit['pose'].merge('x' => 4.0))])
    assert_equal 3.0, StaianoLiveSync.pose(group)['x']
    assert_equal @unit['pose'], StaianoLiveSync.instance_variable_get(:@edits).first[:base]
  end
  def test_duct_waypoint_and_remote_echo_preserve_group
    points = [{ 'x' => 0, 'y' => 0, 'z' => 2 }, { 'x' => 1, 'y' => 0, 'z' => 2 }, { 'x' => 2, 'y' => 0, 'z' => 2 }]
    duct = { 'id' => 'duct1', 'name' => 'Canale', 'revision' => 'v1', 'points' => points,
      'waypoints' => [points[1]], 'scenarioIds' => [], 'shape' => 'circle', 'diameterM' => 0.1, 'color' => '#dcdcd7' }
    push_ducts = lambda do |row|
      StaianoLiveSync.instance_variable_set(:@incoming, { 'projectId' => 'project', 'units' => [], 'ducts' => [row], 'scenarios' => [], 'activeScenarioId' => nil })
      StaianoLiveSync.tick
      assert_nil StaianoLiveSync.instance_variable_get(:@error)
    end
    push_ducts.call(duct)
    group = Sketchup.active_model.entities.first
    group.set_attribute('user', 'note', 'preserve')
    handle = group.entities.grep(Sketchup::Group).find { |g| g.get_attribute(StaianoLiveSync::DICT, 'waypoint') == 0 }
    moved = points[1].merge('x' => 1.1)
    handle.transformation = StaianoLiveSync.transform(moved.merge('rotation' => 0))
    StaianoLiveSync.tick
    assert_equal 1.1, StaianoLiveSync.instance_variable_get(:@duct_edits).first[:position]['x']
    push_ducts.call(duct.merge('waypoints' => [moved], 'points' => [points[0], moved, points[2]]))
    assert_same group, Sketchup.active_model.entities.first
    assert_equal 'preserve', group.get_attribute('user', 'note')
    assert_empty StaianoLiveSync.instance_variable_get(:@duct_edits)
  end

  def test_wall_creation_handle_edit_and_locked
    wall = { 'id' => 'wall1', 'floorId' => 'f1',
      'start' => { 'x' => 0.0, 'y' => 0.0, 'z' => 0.0 }, 'end' => { 'x' => 4.0, 'y' => 0.0, 'z' => 0.0 },
      'thicknessM' => 0.2, 'type' => 'INTERNO', 'heightM' => 2.7, 'locked' => false, 'revision' => 'w1',
      'openings' => [{ 'id' => 'door1', 'offsetM' => 1.0, 'widthM' => 0.9, 'heightM' => 2.1, 'type' => 'door', 'sillHeightM' => 0.0 }] }
    push_wall = lambda do |row|
      StaianoLiveSync.instance_variable_set(:@incoming, { 'projectId' => 'project', 'units' => [], 'walls' => [row], 'scenarios' => [], 'activeScenarioId' => nil })
      StaianoLiveSync.tick
      assert_nil StaianoLiveSync.instance_variable_get(:@error)
    end
    push_wall.call(wall)
    group = Sketchup.active_model.entities.find { |g| g.get_attribute(StaianoLiveSync::DICT, 'kind') == 'wall' }
    refute_nil group
    geometry = group.entities.grep(Sketchup::Group).find { |g| g.get_attribute(StaianoLiveSync::DICT, 'wall_geometry') }
    assert_equal true, geometry.locked
    assert_equal [0, 1], group.entities.grep(Sketchup::Group).filter_map { |g| g.get_attribute(StaianoLiveSync::DICT, 'wall_endpoint') }.sort
    handle = group.entities.grep(Sketchup::Group).find { |g| g.get_attribute(StaianoLiveSync::DICT, 'wall_endpoint') == 0 }
    handle.transformation = StaianoLiveSync.transform({ 'x' => -0.1, 'y' => 0.0, 'z' => 0.0, 'rotation' => 0 })
    StaianoLiveSync.tick
    edit = StaianoLiveSync.instance_variable_get(:@wall_edits).first
    assert_equal 'wall1', edit[:id]
    assert_equal 0, edit[:index]
    assert_equal(-0.1, edit[:position]['x'])
    acked = wall.merge('revision' => 'w2', 'start' => { 'x' => -0.1, 'y' => 0.0, 'z' => 0.0 })
    push_wall.call(acked)
    assert_empty StaianoLiveSync.instance_variable_get(:@wall_edits)
    locked = acked.merge('revision' => 'w3', 'locked' => true)
    push_wall.call(locked)
    assert_empty group.entities.grep(Sketchup::Group).select { |g| !g.get_attribute(StaianoLiveSync::DICT, 'wall_endpoint').nil? }
    StaianoLiveSync.tick
    assert_empty StaianoLiveSync.instance_variable_get(:@wall_edits)
  end

  def test_locked_unit_edits_are_not_reported
    locked_unit = @unit.merge('locked' => true)
    push([locked_unit])
    group = Sketchup.active_model.entities.first
    group.transformation = StaianoLiveSync.transform(@unit['pose'].merge('x' => 3.0))
    group.material = Sketchup::Color.new(1, 2, 3)
    StaianoLiveSync.tick
    assert_empty StaianoLiveSync.instance_variable_get(:@edits)
  end

end
