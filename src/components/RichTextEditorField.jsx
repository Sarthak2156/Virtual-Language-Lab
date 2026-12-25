import React, { Suspense } from 'react';

const LazyRichTextEditor = React.lazy(() => import('./RichTextEditor.jsx'));

export default function RichTextEditorField(props) {
  return (
    <Suspense
      fallback={
        <textarea
          id={props.id}
          className="vll-textarea"
          value={props.value ?? ''}
          disabled
          placeholder={props.placeholder || 'Loading rich-text editor…'}
          style={{ minHeight: props.minHeight || '140px' }}
        />
      }
    >
      <LazyRichTextEditor {...props} />
    </Suspense>
  );
}
