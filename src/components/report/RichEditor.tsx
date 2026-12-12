"use client";
import { useEffect, useRef } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { Table, TableRow, TableCell, TableHeader } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extension-placeholder";
import clsx from "clsx";
import {
  Bold, Italic, Strikethrough, Heading1, Heading2, Heading3, List, ListOrdered, Quote, Code, SquareCode,
  Link2, Table as TableIcon, ImagePlus, Undo2, Redo2, Rows3, Columns3, Trash2, Minus,
} from "lucide-react";
import { uploadFile } from "@/lib/storage";
import { signedImageUrl } from "./images";

/** Görsele kalıcı depolama yolunu (data-path) ekleyen Image eklentisi */
const StoredImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      "data-path": {
        default: null,
        parseHTML: (el) => el.getAttribute("data-path"),
        renderHTML: (attrs) => (attrs["data-path"] ? { "data-path": attrs["data-path"] } : {}),
      },
    };
  },
});

function Btn({ on, active, title, children, disabled }: { on: () => void; active?: boolean; title: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={on}
      className={clsx("flex shrink-0 items-center justify-center rounded p-1.5 text-ink hover:bg-line disabled:opacity-30 max-sm:min-h-11 max-sm:min-w-11", active && "bg-line text-accent")}
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-1 h-5 w-px shrink-0 bg-line-strong" />;

function Toolbar({ editor, onImage }: { editor: Editor; onImage: () => void }) {
  const c = () => editor.chain().focus();
  const inTable = editor.isActive("table");
  return (
    <div className="sticky top-14 z-10 flex flex-nowrap items-center gap-0.5 overflow-x-auto md:top-12 border-b border-line bg-surface-2 px-2 py-1" role="toolbar" aria-label="Biçimlendirme">
      <Btn title="Geri al" on={() => c().undo().run()} disabled={!editor.can().undo()}><Undo2 size={16} /></Btn>
      <Btn title="Yinele" on={() => c().redo().run()} disabled={!editor.can().redo()}><Redo2 size={16} /></Btn>
      <Sep />
      <Btn title="Başlık 1" active={editor.isActive("heading", { level: 1 })} on={() => c().toggleHeading({ level: 1 }).run()}><Heading1 size={16} /></Btn>
      <Btn title="Başlık 2" active={editor.isActive("heading", { level: 2 })} on={() => c().toggleHeading({ level: 2 }).run()}><Heading2 size={16} /></Btn>
      <Btn title="Başlık 3" active={editor.isActive("heading", { level: 3 })} on={() => c().toggleHeading({ level: 3 }).run()}><Heading3 size={16} /></Btn>
      <Sep />
      <Btn title="Kalın" active={editor.isActive("bold")} on={() => c().toggleBold().run()}><Bold size={16} /></Btn>
      <Btn title="İtalik" active={editor.isActive("italic")} on={() => c().toggleItalic().run()}><Italic size={16} /></Btn>
      <Btn title="Üstü çizili" active={editor.isActive("strike")} on={() => c().toggleStrike().run()}><Strikethrough size={16} /></Btn>
      <Btn title="Satır içi kod" active={editor.isActive("code")} on={() => c().toggleCode().run()}><Code size={16} /></Btn>
      <Btn
        title="Bağlantı"
        active={editor.isActive("link")}
        on={() => {
          const prev = editor.getAttributes("link").href as string | undefined;
          const url = window.prompt("Bağlantı adresi (boş bırakırsanız kaldırılır)", prev ?? "https://");
          if (url === null) return;
          if (!url) c().unsetLink().run();
          else c().extendMarkRange("link").setLink({ href: url }).run();
        }}
      ><Link2 size={16} /></Btn>
      <Sep />
      <Btn title="Madde listesi" active={editor.isActive("bulletList")} on={() => c().toggleBulletList().run()}><List size={16} /></Btn>
      <Btn title="Numaralı liste" active={editor.isActive("orderedList")} on={() => c().toggleOrderedList().run()}><ListOrdered size={16} /></Btn>
      <Btn title="Alıntı" active={editor.isActive("blockquote")} on={() => c().toggleBlockquote().run()}><Quote size={16} /></Btn>
      <Btn title="Kod bloğu" active={editor.isActive("codeBlock")} on={() => c().toggleCodeBlock().run()}><SquareCode size={16} /></Btn>
      <Btn title="Yatay çizgi" on={() => c().setHorizontalRule().run()}><Minus size={16} /></Btn>
      <Sep />
      <Btn title="Görsel ekle" on={onImage}><ImagePlus size={16} /></Btn>
      <Btn title="Tablo ekle (3x3)" on={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><TableIcon size={16} /></Btn>
      {inTable && (
        <>
          <Btn title="Satır ekle" on={() => c().addRowAfter().run()}><Rows3 size={16} /></Btn>
          <Btn title="Sütun ekle" on={() => c().addColumnAfter().run()}><Columns3 size={16} /></Btn>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteRow().run()} className="rounded px-1.5 py-1 text-xs text-ink hover:bg-line">Satır sil</button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => c().deleteColumn().run()} className="rounded px-1.5 py-1 text-xs text-ink hover:bg-line">Sütun sil</button>
          <Btn title="Tabloyu sil" on={() => c().deleteTable().run()}><Trash2 size={16} /></Btn>
        </>
      )}
    </div>
  );
}

export function RichEditor({
  content,
  onChange,
  imageFolder,
  editable = true,
  placeholder = "Bu bölümü yazmaya başlayın…",
  label = "Bölüm içeriği",
}: {
  content: string;
  onChange: (html: string) => void;
  imageFolder: string;
  editable?: boolean;
  placeholder?: string;
  label?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const editor = useEditor({
    immediatelyRender: false,
    editable,
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
      StoredImage.configure({ inline: false }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({ placeholder }),
    ],
    content,
    editorProps: {
      attributes: { class: "prose-argun px-6 py-5", "aria-label": label, role: "textbox", "aria-multiline": "true" },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (files.length) {
          files.forEach((f) => insertImage(f));
          return true;
        }
        return false;
      },
      handleDrop: (_view, event) => {
        const files = Array.from((event as DragEvent).dataTransfer?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (files.length) {
          event.preventDefault();
          files.forEach((f) => insertImage(f));
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => onChangeRef.current(editor.getHTML()),
  });

  // İçerik dışarıdan değişirse (bölüm değişti, sürüm geri yüklendi) editörü güncelle
  useEffect(() => {
    if (editor && content !== editor.getHTML()) editor.commands.setContent(content, { emitUpdate: false });
  }, [content, editor]);

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editable, editor]);

  async function insertImage(file: File) {
    if (!editor) return;
    if (file.size > 20 * 1024 * 1024) return alert("Görsel en fazla 20 MB olabilir");
    try {
      const path = await uploadFile("images", imageFolder, file);
      const src = await signedImageUrl(path);
      editor.chain().focus().setImage({ src, alt: file.name, "data-path": path } as never).run();
    } catch (e) {
      alert("Görsel yüklenemedi: " + (e as Error).message);
    }
  }

  if (!editor) return <div className="h-96" />;
  return (
    <div className="rounded-lg border border-line bg-surface">
      {editable && <Toolbar editor={editor} onImage={() => fileRef.current?.click()} />}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) insertImage(f);
          e.target.value = "";
        }}
      />
      <EditorContent editor={editor} />
    </div>
  );
}
