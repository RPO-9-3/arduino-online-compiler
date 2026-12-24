import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import api from '../api/client';
import { requestUploadPort, supportsUpload, uploadSketch } from '../upload/stk500';

interface Project { id: string; name: string; code: string; board_type: string; }

export default function EditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [logs, setLogs] = useState('');
  const [compiling, setCompiling] = useState(false);
  const [firmwareHex, setFirmwareHex] = useState('');
  const [savedCode, setSavedCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  const dirty = project !== null && project.code !== savedCode;
  const busy = saving || compiling || uploading;

  useEffect(() => {
    if (!id) return;
    setFirmwareHex('');
    setProject(null);
    const controller = new AbortController();
    api.get(`/projects/${id}`, { signal: controller.signal }).then(({ data }) => {
      setProject(data);
      setSavedCode(data.code);
    }).catch(error => { if (!controller.signal.aborted) console.error(error); });
    return () => {
      controller.abort();
      wsRef.current?.close();
    };
  }, [id]);

  const handleCompile = async () => {
    if (busy || dirty) return;
    setCompiling(true); setLogs(''); setFirmwareHex('');
    try {
      const { data } = await api.post(`/compile/?project_id=${id}`);
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws/compile/${data.task_id}`);
      wsRef.current = ws;
      ws.onmessage = (ev) => {
        const r = JSON.parse(ev.data);
        if (wsRef.current !== ws) return;
        setLogs(r.status === 'success' && !r.firmware_hex
          ? r.logs + '\nСервер не прислал HEX. Повторите сборку.'
          : r.logs);
        if (r.status === 'success' && r.firmware_hex) setFirmwareHex(r.firmware_hex);
        ws.close();
        setCompiling(false);
      };
      ws.onerror = () => { setLogs('WebSocket error'); setCompiling(false); };
      ws.onclose = () => { if (wsRef.current === ws) setCompiling(false); };
    } catch { setLogs('Compilation failed'); setCompiling(false); }
  };

  const handleDownloadHex = () => {
    if (!firmwareHex) return;
    const hex = atob(firmwareHex);
    const blob = new Blob([hex], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project?.name || 'sketch'}.hex`;
    a.click();
    URL.revokeObjectURL(url);
    setLogs((prev) => prev + '\n\n.hex файл скачан');
  };

  const handleUpload = async () => {
    if (!project || busy || dirty || !firmwareHex || !supportsUpload(project.board_type)) return;
    setUploading(true);
    setLogs((prev) => prev + '\n\n— Прошивка —\n');
    try {
      const port = await requestUploadPort();
      await uploadSketch(port, firmwareHex, (m) => setLogs(prev => prev + m + '\n'), project.board_type);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLogs(prev => prev + 'Ошибка: ' + message + '\n');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    if (!project || busy) return;
    setSaving(true);
    try {
      await api.put(`/projects/${id}`, { code: project.code });
      setSavedCode(project.code);
    } catch {
      setLogs('Не удалось сохранить скетч. Повторите сохранение.');
    } finally {
      setSaving(false);
    }
  };

  if (!project) return <div style={{ textAlign: 'center', padding: '3rem' }}>Loading...</div>;

  const canUpload = supportsUpload(project.board_type);
  const ready = canUpload && !!firmwareHex && !busy && !dirty;
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <button onClick={() => navigate('/projects')} style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer', fontSize: '0.9rem' }}>
          ← Back to projects
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <span style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            {project.board_type === 'arduino:avr:uno' ? 'Arduino Uno' : project.board_type}
          </span>
          <button onClick={handleSave} disabled={busy} style={{ padding: '0.5rem 1rem', background: 'var(--primary)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 500 }}>{saving ? 'Saving…' : dirty ? 'Save *' : 'Save'}</button>
          <button onClick={handleCompile} disabled={busy || dirty} title={dirty ? 'Сначала сохраните изменения' : undefined} style={{ padding: '0.5rem 1rem', background: busy || dirty ? 'var(--text-muted)' : 'var(--primary)', color: 'white', border: 'none', borderRadius: '6px', cursor: busy || dirty ? 'not-allowed' : 'pointer', fontSize: '0.9rem', fontWeight: 500 }}>
            {compiling ? 'Compiling...' : 'Compile'}
          </button>
          <button onClick={handleDownloadHex} disabled={!firmwareHex} style={{ padding: '0.5rem 1rem', background: firmwareHex ? '#28a745' : 'var(--text-muted)', color: 'white', border: 'none', borderRadius: '6px', cursor: firmwareHex ? 'pointer' : 'not-allowed', fontSize: '0.9rem', fontWeight: 500 }}>
            Скачать .hex
          </button>
          <button onClick={handleUpload} disabled={!ready} title={canUpload ? undefined : 'Прошивка через браузер поддерживается только для Uno и Nano с ATmega328P'} style={{ padding: '0.5rem 1rem', background: ready ? '#28a745' : 'var(--text-muted)', color: 'white', border: 'none', borderRadius: '6px', cursor: ready ? 'pointer' : 'not-allowed', fontSize: '0.9rem', fontWeight: 500 }}>
            {uploading ? 'Uploading...' : 'Прошить'}
          </button>
        </div>
      </div>

      <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '1rem' }}>{project.name}</h2>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', height: 'calc(100vh - 280px)' }}>
        <div style={{ borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border)' }}>
          <Editor
            height="100%" defaultLanguage="cpp" value={project.code}
            onChange={(value) => {
              if (value === undefined || value === project.code) return;
              setProject({ ...project, code: value });
              setFirmwareHex('');
            }}
            theme="vs-dark"
            options={{ readOnly: busy, minimap: { enabled: false }, fontSize: 14, lineNumbers: 'on', scrollBeyondLastLine: false }}
          />
        </div>
        <div style={{ background: '#1E1E1E', color: '#D4D4D4', padding: '1.5rem', borderRadius: '8px', overflow: 'auto', fontFamily: 'Consolas, Monaco, monospace', fontSize: '0.9rem', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
          <h3 style={{ marginTop: 0, marginBottom: '1rem', color: 'white', fontSize: '1.1rem', fontWeight: 600 }}>Compilation Output</h3>
          {logs || <span style={{ color: '#718096' }}>Click "Compile" to see output...</span>}
        </div>
      </div>
    </div>
  );
}
