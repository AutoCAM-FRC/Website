"use client";

import { NoTeam } from "@/components/ui/NoTeam";
import { Page } from "@/components/ui/ui";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { motion, AnimatePresence } from "framer-motion";
import styles from "./upload.module.css";
import { useState, useRef, useCallback, useEffect, Suspense } from "react";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { Button, GhostButton, LinkButton, PrimaryButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { CircleAlert, CircleCheck, FileDown, Image as ImageIcon, Plus, Upload as UploadIcon } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { PartCategory, Material, Draft, PendingCategory } from "@/app/types";

type UploadTab = "part" | "box_tube";

interface FileRule {
  pattern: RegExp;
  label: string;
  types: string;
  accept: string;
  error: string;
}

// Plate parts can be a 2D DXF outline (extruded to the category thickness);
// box tubes need a 3D STEP model.
const FILE_RULES: Record<UploadTab, FileRule> = {
  part: {
    pattern: /\.(step|stp|dxf)$/i,
    label: "STEP or DXF file",
    types: ".step, .stp or .dxf",
    accept: ".step,.stp,.dxf",
    error: "Only STEP (.step, .stp) or DXF (.dxf) files are supported",
  },
  box_tube: {
    pattern: /\.(step|stp)$/i,
    label: "STEP file",
    types: ".step or .stp",
    accept: ".step,.stp",
    error: "Only STEP (.step, .stp) files are supported for box tubes",
  },
};

/** A small preview of the picture chosen for a box tube. */
function PicturePreview({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    const show = requestAnimationFrame(() => setUrl(next));
    return () => {
      cancelAnimationFrame(show);
      URL.revokeObjectURL(next);
    };
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img className={styles.picturePreview} src={url} alt="" /> : <span className={styles.picturePreview} />;
}

function formatRelativeTime(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);

  if (diffSec < 5) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

function generateTicketId(): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `AUTO-${timestamp}-${random}`;
}

function UploadPageContent() {
  const { team, teamsLoaded, notifyDraftCountChange, draftCount } = useDashboardEvents();
  const router = useRouter();
  const searchParams = useSearchParams();
  const draftIdParam = searchParams.get("draft");

  const [activeTab, setActiveTab] = useState<UploadTab>(
    searchParams.get("type") === "box_tube" ? "box_tube" : "part",
  );
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form state
  const [tutorialSample, setTutorialSample] = useState(false);
  const [tutorialUploadDone, setTutorialUploadDone] = useState(false);
  const draftIdRef = useRef<number | null>(null);
  const draftSaveRef = useRef<Promise<number | null> | null>(null);
  const submittingRef = useRef(false);
  const draftEpochRef = useRef(0);
  const [name, setName] = useState("");
  const [epic, setEpic] = useState("");
  const [ticket, setTicket] = useState("");
  const [quantity, setQuantity] = useState<number | "">("");
  const [file, setFile] = useState<File | null>(null);
  const [existingFileName, setExistingFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  // An optional picture for a box tube's card. Not part of the draft: it is
  // sent to the tube once the upload has made it.
  const [picture, setPicture] = useState<File | null>(null);
  const [pictureError, setPictureError] = useState<string | null>(null);
  const pictureInputRef = useRef<HTMLInputElement>(null);

  // Part-specific state
  const [categories, setCategories] = useState<PartCategory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newMaterial, setNewMaterial] = useState("");
  const [newThickness, setNewThickness] = useState<number | "">("");
  const [materials, setMaterials] = useState<Material[]>([]);

  useEffect(() => { fetch('/api/tutorial', {cache:'no-store'}).then(r=>r.ok?r.json():null).then(s=>{const active=!!s?.required && s?.practice?.team_id === team?.id;setTutorialSample(active);setTutorialUploadDone(active&&!!s.uploaded);}).catch(()=>{}); }, [team?.id]);
  async function loadTutorialSample() {
    const response = await fetch('/demo-assets/battery-plate.dxf');
    if(!response.ok) { setError('The tutorial part could not be loaded. Check your connection and click Load tutorial part again.'); return; }
    setFile(new File([await response.blob()], 'battery-plate.dxf', {type:'application/dxf'}));
    setName('My tutorial upload'); setEpic('Tutorial'); setQuantity(1); setTicket('TUTORIAL');
    setSelectedCategoryId(categories.find(c=>c.material==='AL 6061'&&c.thickness===.125)?.id ?? null);
  }

  // Draft tracking
  const [currentDraftId, setCurrentDraftId] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Track initial state for dirty checking
  const [initialState, setInitialState] = useState<string>("");

  const fileRule = FILE_RULES[activeTab];
  const isAllowedFile = useCallback((selectedFile: File) => {
    return fileRule.pattern.test(selectedFile.name);
  }, [fileRule]);

  const ensureTicket = useCallback(() => {
    if (ticket) return ticket;
    const generated = generateTicketId();
    setTicket(generated);
    return generated;
  }, [ticket]);

  type DraftOverrides = Partial<{
    name: string | null;
    epic: string | null;
    ticket: string | null;
    quantity: number | "" | null;
    category_id: number | null;
    pending_category: PendingCategory | null;
    type: UploadTab;
  }>;

  const getDraftState = useCallback((overrides: DraftOverrides = {}) => {
    const resolvedName =
      "name" in overrides ? overrides.name : name;
    const resolvedEpic =
      "epic" in overrides ? overrides.epic : epic;
    const resolvedTicket =
      "ticket" in overrides ? overrides.ticket : ticket;
    const resolvedQuantity =
      "quantity" in overrides ? overrides.quantity : quantity;
    const resolvedCategoryId =
      "category_id" in overrides ? overrides.category_id : selectedCategoryId;
    const resolvedType =
      "type" in overrides ? overrides.type : activeTab;
    const resolvedPendingCategory =
      "pending_category" in overrides
        ? overrides.pending_category
        : showNewCategory && newMaterial && newThickness
          ? { material: newMaterial, thickness: Number(newThickness) }
          : null;

    return {
      name: resolvedName || null,
      epic: resolvedEpic || null,
      ticket: resolvedTicket || null,
      quantity:
        resolvedQuantity === "" || resolvedQuantity === null || resolvedQuantity === undefined
          ? null
          : Number(resolvedQuantity),
      category_id: resolvedCategoryId ?? null,
      pending_category: resolvedPendingCategory,
      type: resolvedType,
    };
  }, [
    name,
    epic,
    ticket,
    quantity,
    selectedCategoryId,
    showNewCategory,
    newMaterial,
    newThickness,
    activeTab,
  ]);

  // Load categories and materials on team change
  useEffect(() => {
    if (!team) return;
    const teamId = team.id;
    let mounted = true;

    async function loadData() {
      try {
        const [pcRes, matRes] = await Promise.all([
          fetch(`/api/teams/${teamId}/pc`),
          fetch(`/api/teams/${teamId}/materials`)
        ]);

        if (mounted) {
          if (pcRes.ok) setCategories(await pcRes.json());
          if (matRes.ok) setMaterials(await matRes.json());
        }
      } catch (err) {
        console.error("Failed to load categories/materials:", err);
      }
    }

    loadData();
    return () => { mounted = false; };
  }, [team]);

  // Load existing draft if draft ID is in URL
  useEffect(() => {
    if (!draftIdParam || !team) return;

    const draftId = parseInt(draftIdParam, 10);
    if (isNaN(draftId)) return;

    setIsLoading(true);

    async function loadDraft() {
      try {
        const res = await fetch(`/api/drafts/${draftId}`);
        if (res.ok) {
          const draft: Draft = await res.json();
          draftIdRef.current = draft.id;
        setCurrentDraftId(draft.id);
          setActiveTab(draft.type);
          setName(draft.name ?? "");
          setEpic(draft.epic ?? "");
          setTicket(draft.ticket ?? "");
          setQuantity(draft.quantity ?? "");
          setSelectedCategoryId(draft.category_id ?? null);
          if (draft.pending_category) {
            setShowNewCategory(true);
            setNewMaterial(draft.pending_category.material);
            setNewThickness(draft.pending_category.thickness);
          }
          if (draft.has_file && draft.file_name) {
            setExistingFileName(draft.file_name);
          }
          setLastSaved(new Date(draft.updated_at));
          setInitialState(JSON.stringify({
            name: draft.name, epic: draft.epic, ticket: draft.ticket,
            quantity: draft.quantity, category_id: draft.category_id,
            pending_category: draft.pending_category, type: draft.type
          }));
        }
      } catch (err) {
        console.error("Failed to load draft:", err);
      } finally {
        setIsLoading(false);
      }
    }

    loadDraft();
  }, [draftIdParam, team]);

  const getCurrentState = useCallback(
    () => JSON.stringify(getDraftState()),
    [getDraftState]
  );

  const hasUnsavedChanges = useCallback(() => {
    if (!currentDraftId && !name && !epic && !ticket && !quantity && !file) return false;
    return getCurrentState() !== initialState || file !== null;
  }, [currentDraftId, name, epic, ticket, quantity, file, getCurrentState, initialState]);

  // Auto-save draft when form changes
  useEffect(() => {
    if (!team || !hasUnsavedChanges()) return;

    const epoch=draftEpochRef.current;
    const timeout = setTimeout(() => {
      if(epoch===draftEpochRef.current&&!submittingRef.current)void saveDraft();
    }, 2000);

    return () => clearTimeout(timeout);
  }, [name, epic, ticket, quantity, selectedCategoryId, newMaterial, newThickness, activeTab]);

  // Warn on navigation if unsaved
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  async function saveDraft(overrides: DraftOverrides = {}, force = false) {
    if(submittingRef.current&&!force)return draftIdRef.current;
    const epoch=draftEpochRef.current;
    const promise=(draftSaveRef.current??Promise.resolve(null)).catch(()=>null).then(()=>{
      if(epoch!==draftEpochRef.current||(submittingRef.current&&!force))return draftIdRef.current;
      return saveDraftNow(overrides);
    });
    draftSaveRef.current=promise;
    try{return await promise;}catch(error){if(force)throw error;return null;}
    finally{if(draftSaveRef.current===promise)draftSaveRef.current=null;}
  }

  async function saveDraftNow(overrides: DraftOverrides = {}): Promise<number | null> {
    if (!team) return null;
    const teamId = team.id;
    let savedId = draftIdRef.current ?? currentDraftId;
    setIsSaving(true);
    setError(null);

    try {
      const draftState = getDraftState(overrides);
      const draftData = {
        type: draftState.type,
        name: draftState.name ?? undefined,
        epic: draftState.epic ?? undefined,
        ticket: draftState.ticket ?? undefined,
        quantity: draftState.quantity ?? undefined,
        category_id: draftState.category_id ?? undefined,
        pending_category: draftState.pending_category ?? undefined
      };

      if (savedId) {
        // PATCH existing draft metadata
        const res = await fetch(`/api/drafts/${savedId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draftData)
        });

        if (!res.ok) {
          const problem=await res.json().catch(()=>null);
          throw new Error(problem?.message??"Failed to save draft");
        }

        // If there's a new file, upload it separately
        if (file) {
          const fileFormData = new FormData();
          fileFormData.append("file", file);

          const fileRes = await fetch(`/api/drafts/${savedId}/file`, {
            method: "PATCH",
            body: fileFormData
          });

          if (!fileRes.ok) {const problem=await fileRes.json().catch(()=>null);throw new Error(problem?.message??"Failed to upload draft file");}
          if (fileRes.ok) {
            setExistingFileName(file.name);
            setFile(null);
            setFileError(null);
          }
        }
      } else {
        // POST new draft
        const formData = new FormData();
        formData.append("data", JSON.stringify(draftData));
        if (file) {
          formData.append("file", file);
        }

        const res = await fetch(`/api/teams/${teamId}/drafts`, {
          method: "POST",
          body: formData
        });

        if (!res.ok) {
          const problem=await res.json().catch(()=>null);
          throw new Error(problem?.message??"Failed to create draft");
        }

        const data = await res.json();
        savedId = data.id;
        draftIdRef.current = data.id;
        setCurrentDraftId(data.id);
        if (file) {
          setExistingFileName(file.name);
          setFile(null);
          setFileError(null);
        }
        notifyDraftCountChange?.();
      }

      setLastSaved(new Date());
      setInitialState(JSON.stringify(draftState));
      return savedId;
    } catch (err) {
      console.error("Failed to save draft:", err);
      setError(err instanceof Error?err.message:"Failed to save draft");
      throw err;
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSubmit() {
    if(submittingRef.current || (tutorialSample && tutorialUploadDone))return;
    setError(null);
    const ensuredTicket = ensureTicket();

    // Validate required fields
    const missing = [!name && "name", !epic && "subsystem", !quantity && "quantity"].filter(Boolean);
    if (missing.length) {
      setError(`Add a ${missing.join(", ")} before uploading.`);
      return;
    }

    if (!file && !existingFileName) {
      setError(`Add a ${fileRule.label} (${fileRule.types}) before uploading.`);
      setFileError(fileRule.error);
      return;
    }

    const chosenFileName = file?.name ?? existingFileName;
    if (chosenFileName && !fileRule.pattern.test(chosenFileName)) {
      setError(fileRule.error);
      setFileError(fileRule.error);
      return;
    }

    if (activeTab === "part" && !selectedCategoryId && !(showNewCategory && newMaterial && newThickness)) {
      setError("Choose a category, or create one with its material and thickness.");
      return;
    }

    submittingRef.current=true;
    setIsSubmitting(true);

    try {
      // Use the ID returned by the save, not the previous render’s state.
      const savedId = await saveDraft({ ticket: ensuredTicket },true);
      if (!savedId) throw new Error("The draft could not be saved. Please retry Upload.");

      // Finalize draft
      const res = await fetch(`/api/drafts/${savedId}/finalize`, {
        method: "POST"
      });

      const result = await res.json().catch(() => null);
      if (!res.ok || !result) {
        throw new Error(
          result?.message ??
            "The upload could not be finished. Your draft is saved, so you can click Upload again or find it in Drafts.",
        );
      }
      notifyDraftCountChange?.();

      if (result.type === "box_tube" && picture) {
        const form = new FormData();
        form.append("image", picture);
        const saved = await fetch(`/api/boxTubes/${result.id}/image`, { method: "PUT", body: form });
        if (!saved.ok) {
          const body = await saved.json().catch(() => null);
          resetForm();
          setError(`The box tube is uploaded, but its picture wasn’t saved: ${body?.message ?? "please try again"}.`);
          return;
        }
      }

      // Reset form and redirect
      resetForm();
      if (tutorialSample) {
        setTutorialUploadDone(true);
        window.dispatchEvent(new Event('autocam:tutorial-update'));
        return;
      }

      if (result.type === "part") {
        router.push("/dashboard/plates");
      } else {
        router.push("/dashboard/boxtubes");
      }
    } catch (err) {
      console.error("Failed to submit:", err);
      const message = err instanceof Error ? err.message : "The upload could not be finished. Click Upload to try again.";
      setError(message);
      if (tutorialSample) window.dispatchEvent(new CustomEvent("autocam:tutorial-error", { detail: message }));
    } finally {
      submittingRef.current=false;
      setIsSubmitting(false);
    }
  }

  function resetForm() {
    draftEpochRef.current++;
    draftIdRef.current = null;
    setName("");
    setEpic("");
    setTicket("");
    setQuantity("");
    setFile(null);
    setExistingFileName(null);
    setFileError(null);
    setPicture(null);
    setPictureError(null);
    setSelectedCategoryId(null);
    setShowNewCategory(false);
    setNewMaterial("");
    setNewThickness("");
    setCurrentDraftId(null);
    setLastSaved(null);
    setInitialState("");
    setError(null);
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      const droppedFile = files[0];
      if (!isAllowedFile(droppedFile)) {
        setFileError(fileRule.error);
        return;
      }
      setFileError(null);
      ensureTicket();
      setFile(droppedFile);
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (files && files.length > 0) {
      const selectedFile = files[0];
      if (!isAllowedFile(selectedFile)) {
        setFileError(fileRule.error);
        e.target.value = "";
        return;
      }
      setFileError(null);
      ensureTicket();
      setFile(selectedFile);
    }
  }

  const tutorialLoaded = (file?.name ?? existingFileName) === "battery-plate.dxf";

  if (!team && teamsLoaded) {
    return <NoTeam />;
  }
  if (!team) return <PageSkeleton />;

  if (isLoading) {
    return <PageSkeleton />;
  }

  return (
    <Page
      title="Upload"
      actions={
        draftCount > 0 ? (
          <LinkButton variant="secondary" size="sm" href="/dashboard/drafts">
            Drafts ({draftCount})
          </LinkButton>
        ) : null
      }
    >
      <div className={styles.formShell}>
        <div className={styles.tabs} role="tablist" aria-label="What are you uploading?">
          <button
            role="tab"
            id="upload-tab-part"
            aria-selected={activeTab === "part"}
            aria-controls="upload-panel"
            className={`${styles.tab} ${activeTab === "part" ? styles.active : ""}`}
            onClick={() => setActiveTab("part")}
            type="button"
          >
            Part
          </button>
          <button
            role="tab"
            id="upload-tab-box_tube"
            aria-selected={activeTab === "box_tube"}
            aria-controls="upload-panel"
            className={`${styles.tab} ${activeTab === "box_tube" ? styles.active : ""}`}
            onClick={() => setActiveTab("box_tube")}
            type="button"
          >
            Box tube
          </button>
        </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          id="upload-panel"
          role="tabpanel"
          aria-labelledby={`upload-tab-${activeTab}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className={styles.formContainer}
          data-tour="upload-form"
        >
          {tutorialSample && (tutorialUploadDone ? (
            <p role="status" className={styles.tutorialSuccess}>
              <CircleCheck aria-hidden="true" />
              Practice part uploaded. Click Next in the tour to continue.
            </p>
          ) : (
            <div className={styles.tutorialRow}>
              <SecondaryButton
                disabled={tutorialLoaded}
                onClick={() => void loadTutorialSample()}
              >
                {tutorialLoaded ? <CircleCheck aria-hidden="true" /> : <FileDown aria-hidden="true" />}
                {tutorialLoaded ? "Tutorial part loaded" : "Load tutorial part"}
              </SecondaryButton>
              {tutorialLoaded && <p role="status">Click Upload to save it.</p>}
            </div>
          ))}
          {error && (
            <div className={styles.errorBanner} role="alert">
              <CircleAlert aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className={styles.inputGroup}>
            <label htmlFor="upload-name">Name <span className={styles.required} aria-hidden="true">*</span></label>
            <input
              id="upload-name"
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={activeTab === "part" ? "Battery plate" : "Drivetrain rail"}
            />
          </div>

          <div className={styles.row}>
            <div className={styles.inputGroup}>
              <label htmlFor="upload-subsystem">Subsystem <span className={styles.required} aria-hidden="true">*</span></label>
              <input
                id="upload-subsystem"
                type="text"
                required
                value={epic}
                onChange={e => setEpic(e.target.value)}
                placeholder="Drivetrain, intake, elevator…"
              />
            </div>
            <div className={styles.inputGroup}>
              <label htmlFor="upload-quantity">Quantity <span className={styles.required} aria-hidden="true">*</span></label>
              <input
                id="upload-quantity"
                className="num"
                type="number"
                min="1"
                inputMode="numeric"
                required
                value={quantity}
                onChange={e => setQuantity(e.target.value ? Number(e.target.value) : "")}
                placeholder="1"
              />
            </div>
          </div>

          {activeTab === "part" && (
            <div className={styles.categorySection}>
              <label htmlFor={showNewCategory ? "upload-new-material" : "upload-category"}>
                Category <span className={styles.required} aria-hidden="true">*</span>
              </label>
              {!showNewCategory ? (
                <div className={styles.categorySelector}>
                  <select
                    id="upload-category"
                    value={selectedCategoryId ?? ""}
                    onChange={e => setSelectedCategoryId(Number(e.target.value) || null)}
                  >
                    <option value="">Choose material and thickness</option>
                    {categories.map(cat => (
                      <option key={cat.id} value={cat.id}>
                        {cat.material} · {cat.thickness} in
                      </option>
                    ))}
                  </select>
                  <SecondaryButton
                    onClick={() => {
                      setShowNewCategory(true);
                      setSelectedCategoryId(null);
                    }}
                  >
                    <Plus aria-hidden="true" />
                    New category
                  </SecondaryButton>
                </div>
              ) : (
                <div className={styles.newCategoryForm}>
                  <select
                    id="upload-new-material"
                    aria-label="Material"
                    value={newMaterial}
                    onChange={e => setNewMaterial(e.target.value)}
                  >
                    <option value="">Material</option>
                    {materials.map(m => (
                      <option key={m.id} value={m.name}>{m.name}</option>
                    ))}
                  </select>
                  <input
                    className="num"
                    type="number"
                    step="0.001"
                    min="0"
                    aria-label="Thickness in inches"
                    placeholder="Thickness (in)"
                    value={newThickness}
                    onChange={e => setNewThickness(e.target.value ? Number(e.target.value) : "")}
                  />
                  <GhostButton
                    onClick={() => {
                      setShowNewCategory(false);
                      setNewMaterial("");
                      setNewThickness("");
                    }}
                  >
                    Cancel
                  </GhostButton>
                </div>
              )}
            </div>
          )}

          <div className={styles.fileSection}>
            <span className={styles.fieldLabel} id="upload-file-label">{fileRule.label} <span className={styles.required} aria-hidden="true">*</span></span>
            <div
              className={`${styles.dropZone} ${isDragging ? styles.dragging : ""} ${file || existingFileName ? styles.hasFile : ""}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              role="button"
              tabIndex={0}
              aria-labelledby="upload-file-label"
              aria-describedby={fileError ? "upload-file-error" : undefined}
            >
              {file || existingFileName ? (
                <div className={styles.fileInfo}>
                  <span className={`${styles.fileName} mono`}>{file?.name ?? existingFileName}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFile(null);
                      setExistingFileName(null);
                      setFileError(null);
                    }}
                  >
                    Remove
                  </Button>
                </div>
              ) : (
                <div className={styles.dropZoneContent}>
                  <UploadIcon aria-hidden="true" className={styles.uploadIcon} />
                  <p>Drop a {fileRule.label} here, or click to browse</p>
                  <span className={styles.fileTypes}>{fileRule.types}</span>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept={fileRule.accept}
                onChange={handleFileSelect}
                hidden
              />
            </div>
            {fileError && (
              <span className={styles.fileError} id="upload-file-error" role="alert">{fileError}</span>
            )}
          </div>

          {activeTab === "box_tube" ? (
            <div className={styles.fileSection}>
              <span className={styles.fieldLabel} id="upload-picture-label">
                Picture <span className={styles.optional}>optional</span>
              </span>
              <div className={styles.pictureRow}>
                {picture ? (
                  <>
                    <PicturePreview file={picture} />
                    <span className={`${styles.fileName} mono`}>{picture.name}</span>
                    <Button size="sm" variant="ghost" onClick={() => { setPicture(null); setPictureError(null); }}>
                      Remove
                    </Button>
                  </>
                ) : (
                  <Button size="sm" onClick={() => pictureInputRef.current?.click()} aria-describedby="upload-picture-hint">
                    <ImageIcon aria-hidden="true" />
                    Add a picture
                  </Button>
                )}
                <span className={styles.fileTypes} id="upload-picture-hint">
                  Shown on the tube’s card. PNG, JPEG or WebP, up to 8 MB.
                </span>
              </div>
              <input
                ref={pictureInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-labelledby="upload-picture-label"
                hidden
                onChange={(e) => {
                  const chosen = e.target.files?.[0] ?? null;
                  e.target.value = "";
                  if (!chosen) return;
                  if (!/^image\/(png|jpeg|webp)$/.test(chosen.type)) {
                    setPictureError("Pictures must be PNG, JPEG or WebP.");
                    return;
                  }
                  if (chosen.size > 8 * 1024 * 1024) {
                    setPictureError("Pictures must be 8 MB or smaller.");
                    return;
                  }
                  setPictureError(null);
                  setPicture(chosen);
                }}
              />
              {pictureError ? (
                <span className={styles.fileError} role="alert">{pictureError}</span>
              ) : null}
            </div>
          ) : null}

          <div className={styles.footer}>
            <span className={styles.saveStatus} aria-live="polite">
              {isSaving ? "Saving draft…" : lastSaved ? `Draft saved ${formatRelativeTime(lastSaved)}` : "Changes save as a draft automatically"}
            </span>
            <div className={styles.actions}>
              <SecondaryButton onClick={() => void saveDraft()} disabled={isSaving}>
                Save draft
              </SecondaryButton>
              <PrimaryButton
                onClick={handleSubmit}
                loading={isSubmitting}
                disabled={tutorialSample && tutorialUploadDone}
              >
                {isSubmitting ? "Uploading…" : "Upload"}
              </PrimaryButton>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
      </div>
    </Page>
  );
}

export default function UploadPage() {
  return (
    <Suspense fallback={
      <PageSkeleton />
    }>
      <UploadPageContent />
    </Suspense>
  );
}
