import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';

export default function NewProject() {
  const [name, setName] = useState('');
  const [boardType, setBoardType] = useState('arduino:avr:uno');
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/projects/', {
        name,
        board_type: boardType,
        code: 'void setup() {\n  // put your setup code here\n}\n\nvoid loop() {\n  // put your main code here\n}',
      });
      navigate(`/projects/${data.id}`);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div style={{ maxWidth: '600px', margin: '0 auto' }}>
      <button onClick={() => navigate('/projects')} style={{
        background: 'none',
        border: 'none',
        color: 'var(--primary)',
        cursor: 'pointer',
        marginBottom: '1.5rem',
        fontSize: '0.9rem',
      }}>
        ← Back to projects
      </button>
      
      <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '1.5rem' }}>New Project</h2>
      
      <form onSubmit={handleSubmit} style={{ background: 'var(--card-bg)', padding: '2rem', borderRadius: '12px', border: '1px solid var(--border)' }}>
        <div style={{ marginBottom: '1.5rem' }}>
          <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.9rem', fontWeight: 500 }}>Project Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="My Arduino Project"
            style={{ width: '100%', padding: '0.75rem', border: '1px solid var(--border)', borderRadius: '6px', fontSize: '0.95rem' }}
          />
        </div>
        
        <div style={{ marginBottom: '2rem' }}>
          <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.9rem', fontWeight: 500 }}>Board Type</label>
          <select
            value={boardType}
            onChange={(e) => setBoardType(e.target.value)}
            style={{ width: '100%', padding: '0.75rem', border: '1px solid var(--border)', borderRadius: '6px', fontSize: '0.95rem', background: 'white' }}
          >
            <option value="arduino:avr:uno">Arduino Uno</option>
            <option value="arduino:avr:mega">Arduino Mega</option>
            <option value="arduino:avr:nano">Arduino Nano</option>
          </select>
        </div>
        
        <div style={{ display: 'flex', gap: '1rem' }}>
          <button type="submit" style={{
            padding: '0.875rem 2rem',
            background: 'var(--primary)',
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '1rem',
            fontWeight: 500,
          }}>
            Create Project
          </button>
          <button type="button" onClick={() => navigate('/projects')} style={{
            padding: '0.875rem 2rem',
            background: 'transparent',
            color: 'var(--text)',
            border: '1px solid var(--border)',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '1rem',
          }}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}