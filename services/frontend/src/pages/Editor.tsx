import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import api from '../api/client';

interface Project { id: string; name: string; code: string; board_type: string; }

export default function EditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [logs, setLogs] = useState('');
  const [compiling, setCompiling] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!id) return;
    api.get(`/projects/${id}`).then(({ data }) => setProject(data)).catch(console.error);
    return () => { wsRef.current?.close(); };
  }, [id]);

  const handleCompile = async () => {
    setCompiling(true); setLogs('');
    try {
      const { data } = await api.post(`/compile/?project_id=${id}`);
      const ws = new WebSocket(`ws://${window.location.host}/ws/compile/${data.task_id}`);
      wsRef.current = ws;
      ws.onmessage = (ev) => { const r = JSON.parse(ev.data); setLogs(r.logs); setCompiling(false); };
      ws.onerror = () => { setLogs('WebSocket error'); setCompiling(false); };
      ws.onclose = () => setCompiling(false);
    } catch { setLogs('Compilation failed'); setCompiling(false); }
  };

  const handleSave = async () => {
    if (!project) return;
    try { await api.put(`/projects/${id}`, { code: project.code }); alert('Saved'); }
    catch (err) { console.error(err); }
  };

  if (!project) return <div>Loading...</div>;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', height: 'calc(100vh - 200px)' }}>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ marginBottom: '1rem', display: 'flex', gap: '0.5rem' }}>
          <button onClick={handleSave} style={{ padding: '0.5rem 1rem', background: '#28a745', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>Save</button>
          <button onClick={handleCompile} disabled={compiling} style={{ padding: '0.5rem 1rem', background: compiling ? '#6c757d' : '#007bff', color: 'white', border: 'none', borderRadius: '4px', cursor: compiling ? 'not-allowed' : 'pointer' }}>{compiling ? 'Compiling...' : 'Compile'}</button>
          <button onClick={() => navigate('/projects')} style={{ padding: '0.5rem 1rem', background: '#6c757d', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>Back</button>
        </div>
        <Editor height="100%" defaultLanguage="cpp" value={project.code} onChange={(v) => setProject({ ...project, code: v || '' })} theme="vs-dark" />
      </div>
      <div style={{ background: '#1e1e1e', color: '#d4d4d4', padding: '1rem', borderRadius: '4px', overflow: 'auto', fontFamily: 'monospace', fontSize: '0.9rem', whiteSpace: 'pre-wrap' }}>
        <h3 style={{ marginTop: 0, color: 'white' }}>Compilation Output</h3>
        {logs || 'Click "Compile" to see output...'}
      </div>
    </div>
  );
}