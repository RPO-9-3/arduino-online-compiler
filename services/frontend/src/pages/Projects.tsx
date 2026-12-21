import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';

interface Project { id: string; name: string; board_type: string; updated_at: string; }

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const loadProjects = async () => {
    try { const { data } = await api.get('/projects/'); setProjects(data); }
    catch (err) { console.error(err); }
    finally { setLoading(false); }
  };
  useEffect(() => { loadProjects(); }, []);

  const handleDelete = async (id: string) => {
    if (!confirm('Delete project?')) return;
    try { await api.delete(`/projects/${id}`); loadProjects(); }
    catch (err) { console.error(err); }
  };

  if (loading) return <div>Loading...</div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2rem' }}>
        <h2>My Projects</h2>
        <button onClick={() => navigate('/projects/new')} style={{ padding: '0.75rem 1.5rem', background: '#28a745', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>New Project</button>
      </div>
      {projects.length === 0 ? <p>No projects yet. Create your first one!</p> : (
        <div style={{ display: 'grid', gap: '1rem' }}>
          {projects.map((p) => (
            <div key={p.id} style={{ padding: '1.5rem', background: 'white', border: '1px solid #ddd', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: '0 0 0.5rem 0' }}>{p.name}</h3>
                <p style={{ margin: 0, color: '#666', fontSize: '0.9rem' }}>{p.board_type} • Updated {new Date(p.updated_at).toLocaleString()}</p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button onClick={() => navigate(`/projects/${p.id}`)} style={{ padding: '0.5rem 1rem', background: '#007bff', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>Open</button>
                <button onClick={() => handleDelete(p.id)} style={{ padding: '0.5rem 1rem', background: '#dc3545', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}