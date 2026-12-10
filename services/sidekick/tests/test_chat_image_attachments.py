import base64
from pathlib import Path

from web.api.routes import _normalize_chat_attachments
from web.api.streaming import _build_native_multimodal_message

PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l1sAAAAASUVORK5CYII=')


def test_native_chat_image_includes_actual_uploaded_bytes(tmp_path):
    image = tmp_path / 'screenshot.png'
    image.write_bytes(PNG)
    attachments = _normalize_chat_attachments([{'filename': image.name, 'path': str(image), 'mime': 'image/png', 'is_image': True}])
    result = _build_native_multimodal_message('', 'Describe this', attachments, str(tmp_path), cfg={'agent': {'image_input_mode': 'native'}})
    assert result[0]['text'] == 'Describe this'
    assert base64.b64decode(result[1]['image_url']['url'].split(',', 1)[1]) == PNG


def test_text_vision_mode_receives_only_valid_workspace_image_paths(tmp_path):
    workspace = tmp_path / 'workspace'
    workspace.mkdir()
    image = workspace / 'screenshot.png'
    image.write_bytes(PNG)
    outside = tmp_path / 'outside.png'
    outside.write_bytes(PNG)
    invalid = workspace / 'invalid.png'
    invalid.write_bytes(b'not an image')
    attachments = _normalize_chat_attachments([
        {'filename': p.name, 'path': str(p), 'mime': 'image/png'} for p in (image, outside, invalid)
    ])
    result = _build_native_multimodal_message('', 'Describe this', attachments, str(workspace), cfg={'agent': {'image_input_mode': 'text'}})
    assert isinstance(result, str)
    assert str(image) in result
    assert 'vision_analyze' in result
    assert str(outside) not in result
    assert str(invalid) not in result


def test_upload_result_reaches_native_model_unchanged(tmp_path, monkeypatch):
    from io import BytesIO
    from types import SimpleNamespace
    from web.api import upload

    workspace = tmp_path / 'workspace'
    workspace.mkdir()
    boundary = 'image-fixture-boundary'
    body = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="session_id"\r\n\r\ns1\r\n'
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="screenshot.png"\r\n'
        'Content-Type: image/png\r\n\r\n'
    ).encode() + PNG + f'\r\n--{boundary}--\r\n'.encode()
    handler = SimpleNamespace(headers={'Content-Type': f'multipart/form-data; boundary={boundary}',
                                      'Content-Length': str(len(body))}, rfile=BytesIO(body))
    monkeypatch.setattr(upload, 'get_session', lambda _sid: SimpleNamespace(workspace=str(workspace)))
    monkeypatch.setattr(upload, 'j', lambda _handler, payload, status=200, **_kw: {'status': status, 'payload': payload})
    response = upload.handle_upload(handler)
    assert response['status'] == 200
    attachments = _normalize_chat_attachments([response['payload']])
    message = _build_native_multimodal_message('', 'Describe this', attachments, str(workspace), cfg={'agent': {'image_input_mode': 'native'}})
    assert base64.b64decode(message[1]['image_url']['url'].split(',', 1)[1]) == PNG
