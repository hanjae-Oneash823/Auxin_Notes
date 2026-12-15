import { useEffect, useRef } from 'react';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { TableSyntax, createTablePlugin } from '../editor/extensions/tablePlugin';
import { auxinEditorTheme } from '../editor/extensions/theme';
import { imageFilesFrom } from '../canvas/canvasImages';
import { useLabStore } from './labStore';
import { newLogTable } from './labTables';
import { TEXT_BUTTON } from './labUi';

/** The existing notes table widget, with prose around it and no raw-table editing mode. */
export function LabLogEditor({ value, onChange, readOnly = false, autoFocus = false, onSubmit }: {
  value: string; onChange?: (text: string) => void; readOnly?: boolean; autoFocus?: boolean; onSubmit?: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const handlers = useRef({ onChange, onSubmit });
  handlers.current = { onChange, onSubmit };

  useEffect(() => {
    if (!container.current) return;
    const view = new EditorView({ parent: container.current, state: EditorState.create({
      doc: value,
      extensions: [
        markdown({ extensions: [TableSyntax] }), createTablePlugin(readOnly),
        history(), keymap.of([...defaultKeymap, ...historyKeymap]), EditorView.lineWrapping,
        EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
        EditorView.contentAttributes.of({ 'aria-label': readOnly ? 'Log table' : 'Log entry with tables' }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) handlers.current.onChange?.(update.state.doc.toString());
        }),
        EditorView.domEventHandlers({
          paste(event) { return insertImages(event, event.clipboardData); },
          drop(event) { return insertImages(event, event.dataTransfer); },
        }),
        auxinEditorTheme,
        Prec.highest(EditorView.theme({
          '&': { height: 'auto', backgroundColor: 'transparent', fontSize: 'inherit' },
          '.cm-content': { padding: '0', minHeight: '0', maxWidth: 'none', margin: '0' },
          '.cm-scroller': { overflow: 'auto', maxHeight: readOnly ? 'none' : '55vh', fontFamily: 'inherit' },
        })),
      ],
    }) });
    function insertImages(event: Event, data: DataTransfer | null) {
      if (readOnly) return false;
      const images = imageFilesFrom(data);
      if (!images.length) return false;
      event.preventDefault();
      void Promise.all(images.map(useLabStore.getState().saveLogImage)).then((links) => {
        if (editor.current !== view) return;
        const text = links.filter(Boolean).map((link) => `![](${link})`).join('\n');
        if (text) view.dispatch(view.state.replaceSelection(`\n${text}\n`));
      });
      return true;
    }
    editor.current = view;
    if (autoFocus) view.focus();
    return () => { editor.current = null; view.destroy(); };
    // Initial value mounts the editor; controlled updates are applied separately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly]);

  useEffect(() => {
    const view = editor.current;
    if (view && value !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
  }, [value]);

  return <div className="min-w-0" onKeyDown={(event) => {
    if (event.key === 'Enter' && event.metaKey && handlers.current.onSubmit) {
      event.preventDefault();
      event.stopPropagation();
      (document.activeElement as HTMLElement | null)?.blur();
      requestAnimationFrame(() => handlers.current.onSubmit?.());
    }
  }}>
    <div ref={container} />
    {!readOnly && <button type="button" className={`${TEXT_BUTTON} mt-2`} onMouseDown={(event) => event.preventDefault()} onClick={() => {
      const view = editor.current;
      if (!view) return;
      (document.activeElement as HTMLElement | null)?.blur();
      view.dispatch({ changes: { from: view.state.doc.length, insert: `\n\n${newLogTable()}\n\n` } });
    }}>+ table</button>}
  </div>;
}
