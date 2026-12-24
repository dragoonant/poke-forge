import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './client/styles.css';
import { AUDIO_MANIFEST, audioEngine } from './audio/audio';

const SoundsAudition: React.FC = () => {
  const [lastPlayed, setLastPlayed] = useState<string>('Click any button to audition');

  const trigger = (id: string, cat: 'sfx' | 'music') => {
    audioEngine.wake();
    audioEngine.setSettings(true, true, 0.8);
    if (cat === 'sfx') audioEngine.playSfx(id);
    else audioEngine.playMusic(id);
    setLastPlayed(`${id} (${new Date().toLocaleTimeString()})`);
  };

  return (
    <div className="pf-screen">
      <div className="pf-screen-inner">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 26, textTransform: 'uppercase' }}>Poke Forge — Audio Audition</h1>
            <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: 13 }}>
              Status: Not yet verified by ear by the owner (KB Rule 9). Last played: {lastPlayed}
            </p>
          </div>
          <a href="./index.html" className="pf-btn">Open Game</a>
        </div>

        <h2 style={{ fontSize: 15, color: '#7dd3fc', textTransform: 'uppercase' }}>Sound Effects (Multi-Take Rotation)</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10, marginBottom: 24 }}>
          {AUDIO_MANIFEST.filter(x => x.category === 'sfx').map(item => (
            <div key={item.id} style={{ padding: 12, borderRadius: 10, background: 'rgba(17,32,56,0.85)', border: '1px solid var(--pf-border)' }}>
              <div style={{ fontWeight: 800, fontSize: 14 }}>{item.label}</div>
              <div style={{ fontSize: 11, color: '#94a3b8', margin: '4px 0 8px' }}>
                {item.files.length > 0 ? `${item.files.length} generated takes` : 'Procedural Web Audio floor'}
              </div>
              <button type="button" className="pf-btn pf-btn-sm pf-btn-primary" onClick={() => trigger(item.id, 'sfx')}>
                Play Take
              </button>
            </div>
          ))}
        </div>

        <h2 style={{ fontSize: 15, color: '#fbbf24', textTransform: 'uppercase' }}>Championship Stadium Music</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
          {AUDIO_MANIFEST.filter(x => x.category === 'music').map(item => (
            <div key={item.id} style={{ padding: 12, borderRadius: 10, background: 'rgba(17,32,56,0.85)', border: '1px solid var(--pf-border)' }}>
              <div style={{ fontWeight: 800, fontSize: 14 }}>{item.label}</div>
              <div style={{ fontSize: 11, color: '#94a3b8', margin: '4px 0 8px' }}>
                {item.files.length > 0 ? item.files[0] : 'Pending M6 Audio Studio render'}
              </div>
              <button type="button" className="pf-btn pf-btn-sm pf-btn-gold" onClick={() => trigger(item.id, 'music')}>
                Play Track
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SoundsAudition />
  </React.StrictMode>
);
