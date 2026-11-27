"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { Drill, Layers, Plus, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { DangerButton, PrimaryButton, SecondaryButton } from "@/components/Buttons/Buttons";
import FileUploadModal from "@/components/FileUploadModal/FileUploadModal";
import ToolLibraryEditorModal from "@/components/ToolLibraryEditor/ToolLibraryEditorModal";
import ui from "../../../../settings.module.css";
import { SettingsDialog } from "../../../../SettingsDialog";
import { MachineDetail, MaterialDetail, ToolDetail } from "./Details";
import { useShopSetup, type ShopSetup } from "./useShopSetup";
import styles from "./shopSetup.module.css";

type Kind = "machine" | "material" | "tool";
type Selection = { kind: Kind; id: number } | null;
type Upload = "machine" | "tool" | null;

interface ListItem {
  id: number;
  name: string;
  meta?: string;
  isWarning?: boolean;
}

/** Ask before deleting; returns a request function and the dialog to render. */
function useConfirmDelete(): [(label: string, onConfirm: () => void) => void, ReactNode] {
  const [pending, setPending] = useState<{ label: string; onConfirm: () => void } | null>(null);
  const dialog = pending ? (
    <SettingsDialog
      title={`Delete ${pending.label}?`}
      onClose={() => setPending(null)}
      actions={
        <>
          <SecondaryButton onClick={() => setPending(null)}>Cancel</SecondaryButton>
          <DangerButton onClick={() => { const run = pending.onConfirm; setPending(null); run(); }}>Delete</DangerButton>
        </>
      }
    >
      <p>This removes it for everyone on the team.</p>
    </SettingsDialog>
  ) : null;
  return [(label, onConfirm) => setPending({ label, onConfirm }), dialog];
}

function machineCuts(plates?: boolean, tubes?: boolean): string {
  if (plates && tubes) return "Plates, tubes";
  if (plates) return "Plates";
  if (tubes) return "Tubes";
  return "Nothing";
}

function listGroups(shop: ShopSetup): { kind: Kind; title: string; icon: LucideIcon; addLabel: string; items: ListItem[] }[] {
  return [
    {
      kind: "machine", title: "Machines", icon: Drill, addLabel: "Add machine",
      items: shop.machines.map((m) => ({ id: m.id, name: m.name, meta: machineCuts(m.can_run_plates, m.can_run_box_tubes) })),
    },
    {
      kind: "material", title: "Materials", icon: Layers, addLabel: "Add material",
      items: shop.materials.map((m) => ({ id: m.id, name: m.name, meta: shop.boxTubeMaterialId === m.id ? "Tube stock" : undefined })),
    },
    {
      kind: "tool", title: "Tool libraries", icon: Wrench, addLabel: "Add tool library",
      items: shop.tools.map((t) => ({ id: t.id, name: t.name, meta: t.machine_ids.length === 0 ? "No machine" : undefined, isWarning: t.machine_ids.length === 0 })),
    },
  ];
}

/** The current pick, or the first item when that pick no longer exists. */
function resolveSelection(shop: ShopSetup, selection: Selection): Selection {
  const exists = (kind: Kind, id: number) =>
    (kind === "machine" ? shop.machines : kind === "material" ? shop.materials : shop.tools).some((x) => x.id === id);
  if (selection && exists(selection.kind, selection.id)) return selection;
  if (shop.machines[0]) return { kind: "machine", id: shop.machines[0].id };
  if (shop.materials[0]) return { kind: "material", id: shop.materials[0].id };
  if (shop.tools[0]) return { kind: "tool", id: shop.tools[0].id };
  return null;
}

export default function FusionInputs({ teamId, readOnly = false }: { teamId: number; readOnly?: boolean }) {
  const shop = useShopSetup(teamId);
  const [picked, setPicked] = useState<Selection>(null);
  const [upload, setUpload] = useState<Upload>(null);
  const [editingTool, setEditingTool] = useState<{ id: number; name: string } | null>(null);
  const [confirm, confirmDialog] = useConfirmDelete();
  const selection = resolveSelection(shop, picked);

  async function add(kind: Kind) {
    if (kind !== "material") return setUpload(kind);
    const id = await shop.addMaterial();
    if (id !== null) setPicked({ kind, id });
  }

  async function finishUpload(name: string, file: File) {
    const kind = upload;
    setUpload(null);
    if (!kind) return;
    const id = kind === "machine" ? await shop.addMachine(name, file) : await shop.addTool(name, file);
    if (id !== null) setPicked({ kind, id });
  }

  return (
    <form data-tour="fusion-inputs" onSubmit={(event) => event.preventDefault()}>
      {confirmDialog}
      <FileUploadModal
        isOpen={upload !== null}
        onClose={() => setUpload(null)}
        onSubmit={(name, file) => void finishUpload(name, file)}
        title={upload === "tool" ? "Add tool library" : "Add machine"}
        acceptedFileType={upload === "tool" ? ".json" : ".cps"}
        fileTypeLabel={upload === "tool" ? "JSON" : "CPS"}
      />
      {editingTool ? (
        <ToolLibraryEditorModal isOpen onClose={() => setEditingTool(null)} toolId={editingTool.id} toolName={editingTool.name} />
      ) : null}
      <div className={ui.sectionHead}>
        <h2 className={ui.sectionTitle}>Machines, materials and tools</h2>
      </div>
      {shop.error ? (
        <p className={styles.error} role="alert">
          {shop.error}
          <button type="button" onClick={shop.clearError}>Dismiss</button>
        </p>
      ) : null}
      <div className={styles.shell}>
        <nav className={styles.list} aria-label="Machines, materials and tool libraries">
          {shop.state === "loading" ? <ListSkeleton /> : listGroups(shop).map((group) => (
            <div key={group.kind} className={styles.group}>
              <div className={styles.groupHead}>
                <span>{group.title}</span>
                {readOnly ? null : (
                  <button type="button" className={styles.addIcon} aria-label={group.addLabel} title={group.addLabel} onClick={() => void add(group.kind)}>
                    <Plus aria-hidden="true" />
                  </button>
                )}
              </div>
              {group.items.length === 0 ? <p className={styles.groupEmpty}>None yet</p> : group.items.map((item) => {
                const current = selection?.kind === group.kind && selection.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={styles.item}
                    aria-current={current ? "true" : undefined}
                    onClick={() => setPicked({ kind: group.kind, id: item.id })}
                  >
                    <group.icon aria-hidden="true" />
                    <span className={styles.itemName}>{item.name || "Untitled"}</span>
                    {item.meta ? <span className={item.isWarning ? styles.itemWarn : styles.itemMeta}>{item.meta}</span> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <fieldset className={styles.detail} disabled={readOnly}>
          <Detail shop={shop} selection={selection} readOnly={readOnly} confirm={confirm} onAdd={(kind) => void add(kind)} onEditTools={setEditingTool} />
        </fieldset>
      </div>
    </form>
  );
}

function Detail({ shop, selection, readOnly, confirm, onAdd, onEditTools }: {
  shop: ShopSetup;
  selection: Selection;
  readOnly: boolean;
  confirm: (label: string, onConfirm: () => void) => void;
  onAdd: (kind: Kind) => void;
  onEditTools: (tool: { id: number; name: string }) => void;
}) {
  if (shop.state === "loading") return null;
  if (shop.state === "error") return <p className={styles.quiet}>Reload the page to try again.</p>;
  if (!selection) {
    return (
      <div className={styles.blank}>
        <p className={styles.blankTitle}>Add your first machine</p>
        <p className={styles.quiet}>Upload the Fusion post processor (.cps) your machine uses.</p>
        {readOnly ? null : <PrimaryButton size="sm" onClick={() => onAdd("machine")}><Plus aria-hidden="true" />Add machine</PrimaryButton>}
      </div>
    );
  }
  if (selection.kind === "machine") {
    const machine = shop.machines.find((m) => m.id === selection.id);
    return machine ? <MachineDetail key={machine.id} machine={machine} shop={shop} confirm={confirm} /> : null;
  }
  if (selection.kind === "material") {
    const material = shop.materials.find((m) => m.id === selection.id);
    return material ? <MaterialDetail key={material.id} material={material} shop={shop} confirm={confirm} /> : null;
  }
  const tool = shop.tools.find((t) => t.id === selection.id);
  return tool ? <ToolDetail key={tool.id} tool={tool} shop={shop} confirm={confirm} onEditTools={() => onEditTools({ id: tool.id, name: tool.name })} /> : null;
}

function ListSkeleton() {
  return (
    <div className={styles.group} aria-busy="true" aria-label="Loading">
      {[0, 1, 2].map((i) => <span key={i} className={styles.skeleton} />)}
    </div>
  );
}
