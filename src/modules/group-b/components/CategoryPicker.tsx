import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../../services/supabase";
import { getUploadAuthContext } from "../services/uploadAuth";
import { Button, ConfirmationDialog, Modal, ToastNotification } from "../shared";

export type Category = {
  id: string;
  name: string;
  description: string | null;
  organisation_id: number | null;
};

type Props = {
  value: string;
  onChange: (categoryId: string) => void;
  onCategoriesChange?: (categories: Category[]) => void;
};

const inputClass =
  "w-full border-b border-line bg-transparent px-0 py-3 text-[16px] text-deep outline-none placeholder:text-muted focus:border-deep transition-colors";

export default function CategoryPicker({ value, onChange, onCategoriesChange }: Props) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [orgId, setOrgId] = useState<string | null>(null);

  const [toast, setToast] = useState<{ message: string; variant: "info" | "success" | "error" } | null>(null);

  // Create / edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  // Delete confirmation
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const fetchCategories = useCallback(async () => {
    const { data, error } = await supabase
      .from("categories")
      .select("id, name, description, organisation_id")
      .order("name");

    if (error) {
      setToast({ message: error.message || "Could not load categories.", variant: "error" });
      return;
    }

    const rows = (data ?? []) as Category[];
    setCategories(rows);
    setLoaded(true);
    onCategoriesChange?.(rows);
  }, [onCategoriesChange]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const auth = await getUploadAuthContext();
        if (!cancelled && auth.organisationId) setOrgId(String(auth.organisationId));
      } catch {
        // Not signed in / no org — defaults are still readable.
      }
      if (!cancelled) await fetchCategories();
    })();

    return () => {
      cancelled = true;
    };
  }, [fetchCategories]);

  // Keep the selection valid if the selected category disappears.
  useEffect(() => {
    if (!loaded) return;
    if (value && !categories.some((c) => c.id === value)) {
      onChange(categories[0]?.id ?? "");
    }
    if (!value && categories.length > 0) {
      onChange(categories[0].id);
    }
  }, [loaded, categories, value, onChange]);

  const defaults = useMemo(() => categories.filter((c) => c.organisation_id == null), [categories]);
  const own = useMemo(
    () => categories.filter((c) => c.organisation_id != null && String(c.organisation_id) === String(orgId ?? "")),
    [categories, orgId],
  );

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setModalOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setDescription(cat.description ?? "");
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setEditing(null);
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setToast({ message: "Category name is required.", variant: "error" });
      return;
    }
    if (!orgId) {
      setToast({ message: "Your account is not assigned to an organisation.", variant: "error" });
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        const { error } = await supabase
          .from("categories")
          .update({ name: trimmed, description: description.trim() || null })
          .eq("id", editing.id)
          .eq("organisation_id", orgId);
        if (error) throw error;
        setToast({ message: "Category updated.", variant: "success" });
      } else {
        const { data, error } = await supabase
          .from("categories")
          .insert({
            name: trimmed,
            description: description.trim() || null,
            organisation_id: Number(orgId),
          })
          .select("id, name, description, organisation_id")
          .single();
        if (error) throw error;
        if (data) onChange(String((data as Category).id));
        setToast({ message: "Category created.", variant: "success" });
      }

      setModalOpen(false);
      setEditing(null);
      await fetchCategories();
    } catch (err: any) {
      setToast({ message: err?.message || "Could not save category.", variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting || !orgId) return;
    setDeleteBusy(true);
    try {
      const { error } = await supabase
        .from("categories")
        .delete()
        .eq("id", deleting.id)
        .eq("organisation_id", orgId);

      if (error) {
        // FK is NO ACTION — a category still referenced by materials cannot be deleted.
        if (error.code === "23503") {
          throw new Error(
            "This category is still used by one or more materials. Reassign or delete those materials first.",
          );
        }
        throw error;
      }

      setToast({ message: "Category deleted.", variant: "success" });
      setDeleting(null);
      await fetchCategories();
    } catch (err: any) {
      setToast({ message: err?.message || "Could not delete category.", variant: "error" });
    } finally {
      setDeleteBusy(false);
    }
  };

  const selected = categories.find((c) => c.id === value) ?? null;
  const selectedIsOwn =
    !!selected && selected.organisation_id != null && String(selected.organisation_id) === String(orgId ?? "");

  return (
    <div>
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <select
            className={inputClass + " cursor-pointer"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            disabled={!loaded || categories.length === 0}
          >
            {!loaded && <option value="">Loading categories...</option>}
            {loaded && categories.length === 0 && <option value="">No categories available</option>}

            {defaults.length > 0 && (
              <optgroup label="Default categories">
                {defaults.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </optgroup>
            )}

            {own.length > 0 && (
              <optgroup label="Your organisation's categories">
                {own.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="shrink-0 border border-line bg-mint px-4 py-2.5 text-[14px] font-semibold text-deep hover:bg-line transition-colors"
        >
          + New
        </button>
      </div>

      {selected && (
        <div className="mt-3 flex items-center gap-3 text-[13px] text-muted">
          <span>{selectedIsOwn ? "Organisation category — editable." : "Default category — read-only."}</span>
          {selectedIsOwn && (
            <>
              <button
                type="button"
                onClick={() => openEdit(selected)}
                className="font-semibold text-brand hover:underline"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setDeleting(selected)}
                className="font-semibold text-rose-text hover:underline"
              >
                Delete
              </button>
            </>
          )}
        </div>
      )}

      {/* Create / Edit modal */}
      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editing ? "Edit category" : "New category"}
        size="sm"
        dismissible={!saving}
        actions={
          <>
            <Button variant="text" onClick={closeModal} disabled={saving}>
              Cancel
            </Button>
            <Button type="button" loading={saving} onClick={handleSave}>
              {editing ? "Save changes" : "Create category"}
            </Button>
          </>
        }
      >
        <div className="space-y-6">
          <div>
            <label className="block text-[13px] font-semibold uppercase tracking-[0.12em] text-muted mb-1">
              Name <span className="text-rose-text">*</span>
            </label>
            <input
              type="text"
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. African Literature"
              autoFocus
            />
          </div>
          <div>
            <label className="block text-[13px] font-semibold uppercase tracking-[0.12em] text-muted mb-1">
              Description (optional)
            </label>
            <textarea
              className={inputClass + " h-24 resize-none"}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What belongs in this category?"
            />
          </div>
        </div>
      </Modal>

      {/* Delete confirmation */}
      <ConfirmationDialog
        open={!!deleting}
        title="Delete category"
        description={
          deleting
            ? `Delete “${deleting.name}”? This cannot be undone. Categories still used by materials cannot be deleted.`
            : ""
        }
        confirmLabel="Delete"
        tone="danger"
        loading={deleteBusy}
        onConfirm={handleDelete}
        onCancel={() => {
          if (!deleteBusy) setDeleting(null);
        }}
      />

      <ToastNotification
        open={!!toast}
        message={toast?.message ?? ""}
        variant={toast?.variant ?? "info"}
        onClose={() => setToast(null)}
        placement="top-right"
      />
    </div>
  );
}