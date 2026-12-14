require 'minitest/autorun'
require 'socket'
require 'json'
$LOADED_FEATURES << 'sketchup.rb'
def file_loaded?(_); true; end
require_relative '../staiano_live_sync/main'

class BridgeTest < Minitest::Test
  def setup
    StaianoLiveSync.instance_variable_set(:@token, 'a' * 48)
    StaianoLiveSync.instance_variable_set(:@client_id, nil)
  end

  def request(method, headers, body = '')
    listener = TCPServer.new('127.0.0.1', 0)
    client = TCPSocket.new('127.0.0.1', listener.addr[1])
    server = listener.accept
    listener.close
    thread = Thread.new { StaianoLiveSync.serve(server) }
    client.write("#{method} /sync HTTP/1.1\r\n#{headers}Content-Length: #{body.bytesize}\r\n\r\n#{body}")
    client.close_write
    result = client.read
    thread.join
    client.close
    result
  end

  def test_rejects_foreign_origin_and_missing_token
    assert_includes request('GET', "Origin: http://evil.example\r\nAuthorization: Bearer #{'a' * 48}\r\n"), '403 Forbidden'
    assert_includes request('GET', "Origin: http://127.0.0.1:3015\r\n"), '401 Unauthorized'
  end

  def test_preflight_and_authenticated_snapshot
    headers = "Origin: http://127.0.0.1:3015\r\nAuthorization: Bearer #{'a' * 48}\r\nX-Staiano-Client: #{'b' * 36}\r\n"
    assert_includes request('OPTIONS', headers), 'Access-Control-Allow-Origin: http://127.0.0.1:3015'
    assert_includes request('POST', headers, JSON.generate(projectId: 'p', units: [])), '200 OK'
    assert_includes request('GET', headers), '"edits":[]'
    assert_includes request('GET', headers.sub('b' * 36, 'c' * 36)), '409 Conflict'
  end

  def test_rotation_wrap_is_equivalent
    a = { 'x' => 1, 'y' => 2, 'z' => 3, 'rotation' => 0 }
    assert StaianoLiveSync.same(a, a.merge('rotation' => 2 * Math::PI))
    refute StaianoLiveSync.same(a, a.merge('x' => 2))
  end
end
