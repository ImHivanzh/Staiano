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

  def test_accepts_configured_https_origin
    StaianoLiveSync.instance_variable_set(:@origin, 'https://hvac.internal.staianopoint.com')
    headers = "Origin: https://hvac.internal.staianopoint.com\r\nAuthorization: Bearer #{'a' * 48}\r\nX-Staiano-Client: #{'d' * 36}\r\n"
    assert_includes request('GET', headers), '200 OK'
    assert_includes request('GET', headers.sub('https://hvac.internal.staianopoint.com', 'http://127.0.0.1:3015')), '403 Forbidden'
  ensure
    StaianoLiveSync.instance_variable_set(:@origin, nil)
  end

  def test_valid_origin_accepts_plain_origins
    assert StaianoLiveSync.valid_origin?('https://hvac.internal.staianopoint.com')
    assert StaianoLiveSync.valid_origin?('https://hvac.internal.staianopoint.com:8443')
    assert StaianoLiveSync.valid_origin?('http://127.0.0.1:3015')
  end

  def test_valid_origin_rejects_malformed_origins
    refute StaianoLiveSync.valid_origin?('https://hvac.internal.staianopoint.com:65536')
    refute StaianoLiveSync.valid_origin?('https://hvac.internal.staianopoint.com/')
    refute StaianoLiveSync.valid_origin?('http://127.0.0.1:3015/x')
    refute StaianoLiveSync.valid_origin?('javascript://alert(1)')
    refute StaianoLiveSync.valid_origin?('')
    refute StaianoLiveSync.valid_origin?(nil)
  end

  def test_valid_origin_accepts_ipv6_and_underscore_hosts
    assert StaianoLiveSync.valid_origin?('http://[::1]:3015')
    assert StaianoLiveSync.valid_origin?('http://[::1]')
    assert StaianoLiveSync.valid_origin?('https://staiano_internal.example.com')
    refute StaianoLiveSync.valid_origin?('http://[::1]:99999')
  end

  def test_rotation_wrap_is_equivalent
    a = { 'x' => 1, 'y' => 2, 'z' => 3, 'rotation' => 0 }
    assert StaianoLiveSync.same(a, a.merge('rotation' => 2 * Math::PI))
    refute StaianoLiveSync.same(a, a.merge('x' => 2))
  end
end
