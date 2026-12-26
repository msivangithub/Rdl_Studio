// RDL Studio page: your Studio's screens (in a shadow root) + "Save as report".
import React, { useEffect, useRef } from 'react';
import { mountStudio } from './studioUi.js';

export default function StudioPage({ onSaved }) {
  const host = useRef(null);
  const saved = useRef(onSaved);
  saved.current = onSaved;
  useEffect(() => {
    const root = host.current.shadowRoot || host.current.attachShadow({ mode: 'open' });
    return mountStudio(root, { onSaved: (ids) => saved.current?.(ids) });
  }, []);
  return <div ref={host} className="studio-host" />;
}
