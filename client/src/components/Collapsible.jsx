// Every section can be collapsed from its heading.
import React from 'react';

export default function Collapsible({ id, title, open, onToggle, className = '', as: Tag = 'section', innerRef, busy, children }) {
  const bodyId = id + '-body';
  return (
    <Tag id={id} ref={innerRef} className={'coll ' + (open ? '' : 'shut ') + className} aria-busy={busy || undefined}>
      <h2>
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => onToggle(id)}>{title}</button>
      </h2>
      <div id={bodyId} hidden={!open}>{children}</div>
    </Tag>
  );
}
