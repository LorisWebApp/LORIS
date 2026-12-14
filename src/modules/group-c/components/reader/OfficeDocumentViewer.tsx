import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize, Minimize, PanelRight, Trash2 } from "lucide-react";
import type { OfficeDocument } from "../../services/officeContent.service";
import type { Highlight, Note } from "../../types/reader.types";
import type { HighlightColor } from "../../types/userLibrary.types";
import { highlightsService, notesService } from "../../services/notes.service";
import { newId } from "../../services/userCrud";
import { HighlightTool, type TextSelectionInfo } from "./HighlightTool";
import { NoteEditorModal } from "./NoteEditorModal";
import { HIGHLIGHT_WASH, HIGHLIGHT_DOT } from "./highlightStyles";
import { Button } from "../user/sharedUi";

interface Props { officeDocument: OfficeDocument; materialId: string; }
interface EditorState { page: number; quote?: string; note?: Note; }

export default function OfficeDocumentViewer({ officeDocument, materialId }: Props) {
  const [page, setPage] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [selection, setSelection] = useState<TextSelectionInfo | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [loadingAnnotations, setLoadingAnnotations] = useState(true);
  const [message, setMessage] = useState("");
  const viewerRef = useRef<HTMLElement>(null);
  const current = officeDocument.pages[page - 1];

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === viewerRef.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingAnnotations(true);
    Promise.all([notesService.list(materialId), highlightsService.list(materialId)])
      .then(([savedNotes, savedHighlights]) => {
        if (active) { setNotes(savedNotes); setHighlights(savedHighlights); }
      })
      .catch((error: unknown) => {
        console.error("Could not load Office document annotations", error);
        if (active) setMessage("Annotations could not be loaded. Please try again.");
      })
      .finally(() => { if (active) setLoadingAnnotations(false); });
    return () => { active = false; };
  }, [materialId]);

  const toggleFullscreen = async () => {
    if (document.fullscreenElement === viewerRef.current) await document.exitFullscreen();
    else await viewerRef.current?.requestFullscreen();
  };

  const clearSelection = () => { window.getSelection()?.removeAllRanges(); setSelection(null); };

  const captureSelection = useCallback(() => {
    const selected = window.getSelection();
    if (!selected || selected.isCollapsed || !selected.rangeCount) { setSelection(null); return; }
    const range = selected.getRangeAt(0);
    const startElement = range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element).closest<HTMLElement>("[data-office-paragraph]")
      : range.startContainer.parentElement?.closest<HTMLElement>("[data-office-paragraph]");
    const endElement = range.endContainer.nodeType === Node.ELEMENT_NODE
      ? (range.endContainer as Element).closest<HTMLElement>("[data-office-paragraph]")
      : range.endContainer.parentElement?.closest<HTMLElement>("[data-office-paragraph]");
    if (!startElement || startElement !== endElement) { setSelection(null); return; }
    const paragraph = Number(startElement.dataset.officeParagraph);
    const startRange = document.createRange(); startRange.selectNodeContents(startElement); startRange.setEnd(range.startContainer, range.startOffset);
    const endRange = document.createRange(); endRange.selectNodeContents(startElement); endRange.setEnd(range.endContainer, range.endOffset);
    const start = startRange.toString().length;
    const end = endRange.toString().length;
    const rawText = selected.toString();
    const text = rawText.trim();
    const leadingWhitespace = rawText.length - rawText.trimStart().length;
    if (!text || end <= start) { setSelection(null); return; }
    const normalizedStart = start + leadingWhitespace;
    const normalizedEnd = normalizedStart + text.length;
    const rect = range.getBoundingClientRect();
    setSelection({ page, paragraph, start: normalizedStart, end: normalizedEnd, text, x: rect.left + rect.width / 2, y: rect.top });
  }, [page]);

  const saveHighlight = async (color: HighlightColor) => {
    if (!selection) return;
    const { x: _x, y: _y, ...position } = selection;
    const item: Highlight = {
      id: newId(), materialId, materialTitle: officeDocument.title,
      ...position, color, createdAt: new Date().toISOString(),
      locator: { format: officeDocument.format.toLowerCase(), page, paragraph: position.paragraph, start: position.start, end: position.end },
    };
    try {
      await highlightsService.create(item);
      setHighlights((items) => [item, ...items]);
      setMessage("Highlight saved.");
    } catch (error) {
      console.error("Could not save Office highlight", error);
      setMessage("Highlight could not be saved. Please try again.");
    }
    clearSelection();
  };

  const saveNote = async (text: string) => {
    if (!editor) return;
    const timestamp = new Date().toISOString();
    try {
      if (editor.note) {
        const updated = { ...editor.note, text, updatedAt: timestamp };
        await notesService.update(updated);
        setNotes((items) => items.map((item) => item.id === updated.id ? updated : item));
      } else {
        const item: Note = {
          id: newId(), materialId, materialTitle: officeDocument.title,
          page: editor.page, text, quote: editor.quote,
          createdAt: timestamp, updatedAt: timestamp,
          locator: { format: officeDocument.format.toLowerCase(), page: editor.page },
        };
        await notesService.create(item);
        setNotes((items) => [item, ...items]);
      }
      setEditor(null); setMessage("Note saved.");
    } catch (error) {
      console.error("Could not save Office note", error);
      setMessage("Note could not be saved. Please try again.");
    }
  };

  const removeHighlight = async (id: string) => {
    try { await highlightsService.remove(id); setHighlights((items) => items.filter((item) => item.id !== id)); }
    catch (error) { console.error(error); setMessage("Could not remove highlight."); }
  };
  const removeNote = async (id: string) => {
    try { await notesService.remove(id); setNotes((items) => items.filter((item) => item.id !== id)); }
    catch (error) { console.error(error); setMessage("Could not remove note."); }
  };

  const currentHighlights = useMemo(() => highlights.filter((item) => item.page === page), [highlights, page]);
  let paragraphIndex = -1;

  return (
    <section ref={viewerRef} className={`${fullscreen ? "fixed inset-0 z-[100] overflow-auto" : "min-h-screen"} flex flex-col bg-[#EFFAF7]`}>
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-[#092F2C] px-4 py-3 text-white">
        <div className="min-w-0"><p className="m-0 truncate font-semibold">{officeDocument.title}</p><p className="m-0 text-xs text-white/70">{officeDocument.format} · {officeDocument.pages.length} {officeDocument.format === "PPTX" ? "slides" : "pages"}</p></div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setPanelOpen((open) => !open)} className="rounded-md p-2 hover:bg-white/10" aria-label="Toggle notes and highlights"><PanelRight size={20}/></button>
          <button type="button" onClick={() => void toggleFullscreen()} className="rounded-md p-2 hover:bg-white/10" aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}>{fullscreen ? <Minimize size={20}/> : <Maximize size={20}/>}</button>
        </div>
      </header>
      {message && <div role="status" className="flex items-center justify-between bg-emerald-50 px-4 py-2 text-sm text-emerald-900">{message}<button type="button" onClick={() => setMessage("")} aria-label="Dismiss message">×</button></div>}
      <div className="flex min-h-0 flex-1">
        <main className="mx-auto my-8 w-full max-w-5xl flex-1 px-4" onMouseUp={captureSelection} onKeyUp={captureSelection}>
          <article className={`mx-auto min-h-[65vh] max-w-4xl rounded-lg bg-white p-8 shadow-xl sm:p-12 ${officeDocument.format === "PPTX" ? "aspect-[16/9]" : ""}`}>
            <div className="space-y-5">
              {current?.blocks.map((block, index) => {
                if (block.type === "image") return <img key={index} src={block.src} alt={block.alt} className="mx-auto max-h-[55vh] max-w-full object-contain" />;
                if (block.type === "paragraph") {
                  paragraphIndex += 1;
                  const pIndex = paragraphIndex;
                  const matches = currentHighlights.filter((h) => h.paragraph === pIndex).sort((a,b) => a.start-b.start);
                  const segments: Array<{ text: string; color?: HighlightColor }> = [];
                  let cursor = 0;
                  for (const h of matches) {
                    if (h.start < cursor || h.start < 0 || h.end > block.text.length || h.end <= h.start) continue;
                    if (h.start > cursor) segments.push({ text: block.text.slice(cursor, h.start) });
                    segments.push({ text: block.text.slice(h.start, h.end), color: h.color }); cursor = h.end;
                  }
                  if (cursor < block.text.length) segments.push({ text: block.text.slice(cursor) });
                  const className = block.style === "title" ? "text-3xl font-semibold text-[#142B24]" : block.style === "heading" ? "text-2xl font-semibold text-[#142B24]" : block.style === "bullet" ? "ml-6 list-item list-disc text-base leading-7 text-slate-800" : "whitespace-pre-wrap text-base leading-8 text-slate-800";
                  return <p key={index} data-office-paragraph={pIndex} className={className}>{segments.map((segment, i) => segment.color ? <mark key={i} className={`${HIGHLIGHT_WASH[segment.color]} rounded px-0.5`}>{segment.text}</mark> : <span key={i}>{segment.text}</span>)}</p>;
                }
                return <div key={index} className="overflow-x-auto"><table className="w-full border-collapse text-left text-sm"><tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} className="border border-slate-300 px-3 py-2">{cell}</td>)}</tr>)}</tbody></table></div>;
              })}
              {!current?.blocks.length && <p className="text-center text-slate-500">This {officeDocument.format === "PPTX" ? "slide" : "page"} contains no extractable text.</p>}
            </div>
          </article>
        </main>
        {panelOpen && <aside className="w-80 shrink-0 overflow-y-auto border-l border-[#D1F0E0] bg-white p-4">
          <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold text-[#142B24]">Notes & highlights</h2><button type="button" onClick={() => setPanelOpen(false)} aria-label="Close notes panel">×</button></div>
          <Button type="button" variant="outline" size="sm" onClick={() => setEditor({ page })}>Add note for {officeDocument.format === "PPTX" ? "slide" : "page"} {page}</Button>
          {loadingAnnotations && <p className="py-3 text-sm text-slate-500">Loading annotations…</p>}
          <h3 className="mt-5 text-sm font-semibold">Highlights</h3>
          {highlights.length === 0 && !loadingAnnotations && <p className="text-sm text-slate-500">No highlights yet. Select text to highlight it.</p>}
          {highlights.map((item) => <div key={item.id} className="flex gap-2 border-b py-3"><button type="button" className="min-w-0 flex-1 text-left" onClick={() => setPage(item.page)}><span className="text-xs text-slate-500">{officeDocument.format === "PPTX" ? "Slide" : "Page"} {item.page}</span><span className="block text-sm"><span className={`mr-2 inline-block size-2 rounded-full ${HIGHLIGHT_DOT[item.color]}`}/>{item.text}</span></button><button type="button" onClick={() => void removeHighlight(item.id)} aria-label="Delete highlight"><Trash2 size={15}/></button></div>)}
          <h3 className="mt-5 text-sm font-semibold">Notes</h3>
          {notes.length === 0 && !loadingAnnotations && <p className="text-sm text-slate-500">No notes yet.</p>}
          {notes.map((item) => <div key={item.id} className="border-b py-3"><button type="button" className="block w-full text-left" onClick={() => { setPage(item.page); setEditor({ page: item.page, quote: item.quote, note: item }); }}><span className="text-xs text-slate-500">{officeDocument.format === "PPTX" ? "Slide" : "Page"} {item.page}</span><span className="block whitespace-pre-wrap text-sm text-slate-800">{item.text}</span>{item.quote && <span className="mt-1 block text-xs italic text-slate-500">“{item.quote}”</span>}</button><button type="button" className="mt-1 text-xs text-red-700" onClick={() => void removeNote(item.id)}>Delete note</button></div>)}
        </aside>}
      </div>
      <footer className="sticky bottom-0 flex items-center justify-center gap-5 border-t border-[#D1F0E0] bg-white/95 px-4 py-3">
        <button type="button" disabled={page <= 1} onClick={() => { setPage((value) => Math.max(1, value - 1)); clearSelection(); }} className="rounded-md p-2 disabled:opacity-30" aria-label="Previous page"><ChevronLeft/></button>
        <span className="text-sm text-[#142B24]">{page} / {officeDocument.pages.length}</span>
        <button type="button" disabled={page >= officeDocument.pages.length} onClick={() => { setPage((value) => Math.min(officeDocument.pages.length, value + 1)); clearSelection(); }} className="rounded-md p-2 disabled:opacity-30" aria-label="Next page"><ChevronRight/></button>
      </footer>
      {selection && <HighlightTool selection={selection} onHighlight={(color) => void saveHighlight(color)} onAddNote={() => { setEditor({ page: selection.page, quote: selection.text }); clearSelection(); }} onDismiss={clearSelection}/>}
      <NoteEditorModal open={editor !== null} title={editor?.note ? "Edit note" : `Add note · ${officeDocument.format === "PPTX" ? "slide" : "page"} ${editor?.page ?? page}`} quote={editor?.quote} initialText={editor?.note?.text} onClose={() => setEditor(null)} onSave={saveNote}/>
    </section>
  );
}
