"use client";

import { Download, Pencil } from "lucide-react";
import { SecondaryButton } from "@/components/Buttons/Buttons";
import type { Machine, Material } from "@/app/types";
import { DetailHeader, LinkList, Row, Segmented, Toggle } from "./parts";
import { toggleId, type Orientation, type ShopSetup, type ToolLibrary } from "./useShopSetup";
import styles from "./shopSetup.module.css";

type Confirm = (label: string, onConfirm: () => void) => void;

const ORIENTATIONS: { value: Orientation; label: string }[] = [
  { value: "vertical", label: "Vertical" },
  { value: "horizontal", label: "Horizontal" },
];

function linkedTools(tools: ToolLibrary[], key: "machine_ids" | "material_ids", id: number) {
  return tools.filter((t) => t[key].includes(id)).map((t) => t.id);
}

/** A side of the largest sheet; saved when the field is left, blank for no limit. */
function LimitInput({ label, value, onSave }: { label: string; value: number | null | undefined; onSave: (value: number | null) => void }) {
  return (
    <input
      key={value ?? "none"}
      className={styles.sizeInput}
      type="number"
      inputMode="decimal"
      min={1}
      step={0.5}
      aria-label={label}
      placeholder="—"
      defaultValue={value ?? ""}
      onBlur={(e) => {
        const raw = e.currentTarget.value.trim();
        const next = raw === "" ? null : Number(raw);
        if (next !== null && (!Number.isFinite(next) || next <= 0)) {
          e.currentTarget.value = value == null ? "" : String(value);
          return;
        }
        if (next !== (value ?? null)) onSave(next);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

function SheetLimitFields({ machine, shop }: { machine: Machine; shop: ShopSetup }) {
  return (
    <div className={styles.sizeFields}>
      <LimitInput label="Largest sheet width" value={machine.max_sheet_width} onSave={(v) => shop.patchMachine(machine.id, { max_sheet_width: v })} />
      <span aria-hidden="true">×</span>
      <LimitInput label="Largest sheet length" value={machine.max_sheet_length} onSave={(v) => shop.patchMachine(machine.id, { max_sheet_length: v })} />
      <span className={styles.sizeUnit}>in</span>
    </div>
  );
}

export function MachineDetail({ machine, shop, confirm }: { machine: Machine; shop: ShopSetup; confirm: Confirm }) {
  const label = machine.name ? `“${machine.name}”` : "this machine";
  return (
    <>
      <DetailHeader
        name={machine.name}
        placeholder="Machine name"
        onRename={(name) => shop.patchMachine(machine.id, { name })}
        onDelete={() => confirm(label, () => void shop.deleteMachine(machine.id))}
        deleteLabel="Delete"
      />
      <Row label="Cuts">
        <div className={styles.toggles}>
          <Toggle pressed={Boolean(machine.can_run_plates)} onClick={() => shop.patchMachine(machine.id, { can_run_plates: !machine.can_run_plates })}>Plates</Toggle>
          <Toggle pressed={Boolean(machine.can_run_box_tubes)} onClick={() => shop.patchMachine(machine.id, { can_run_box_tubes: !machine.can_run_box_tubes })}>Box tubes</Toggle>
        </div>
      </Row>
      {machine.can_run_plates ? (
        <Row label="Largest sheet" hint="Inches, either way round. Blank: no limit">
          <SheetLimitFields machine={machine} shop={shop} />
        </Row>
      ) : null}
      {machine.can_run_box_tubes ? (
        <Row label="Box tube clamp" hint="Default for new box tube jobs">
          <Segmented
            label="Box tube clamp"
            value={machine.box_tube_default_orientation ?? "vertical"}
            options={ORIENTATIONS}
            onChange={(value) => shop.patchMachine(machine.id, { box_tube_default_orientation: value })}
          />
        </Row>
      ) : null}
      <Row label="Post processor">
        <SecondaryButton size="sm" onClick={() => void shop.downloadPost(machine.id)}>
          <Download aria-hidden="true" />
          Download .cps
        </SecondaryButton>
      </Row>
      <Row label="Tool libraries">
        <LinkList
          options={shop.tools}
          selected={linkedTools(shop.tools, "machine_ids", machine.id)}
          onToggle={(toolId) => shop.updateTool(toolId, (t) => ({ ...t, machine_ids: toggleId(t.machine_ids, machine.id) }))}
          empty="No tool libraries yet."
        />
      </Row>
    </>
  );
}

export function MaterialDetail({ material, shop, confirm }: { material: Material; shop: ShopSetup; confirm: Confirm }) {
  const isTubeStock = shop.boxTubeMaterialId === material.id;
  const label = material.name ? `“${material.name}”` : "this material";
  return (
    <>
      <DetailHeader
        name={material.name}
        placeholder="Material name, like AL 6061"
        onRename={(name) => shop.renameMaterial(material.id, name)}
        onDelete={() => confirm(label, () => void shop.deleteMaterial(material.id))}
        deleteLabel="Delete"
      />
      <Row label="Box tubes" hint={shop.boxTubeMaterialId === null ? "None chosen: the first aluminum is used" : undefined}>
        <Toggle pressed={isTubeStock} onClick={() => shop.setBoxTubeMaterial(isTubeStock ? null : material.id)}>
          Box tube stock
        </Toggle>
      </Row>
      <Row label="Tool libraries">
        <LinkList
          options={shop.tools}
          selected={linkedTools(shop.tools, "material_ids", material.id)}
          onToggle={(toolId) => shop.updateTool(toolId, (t) => ({ ...t, material_ids: toggleId(t.material_ids, material.id) }))}
          empty="No tool libraries yet."
        />
      </Row>
    </>
  );
}

export function ToolDetail({ tool, shop, confirm, onEditTools }: { tool: ToolLibrary; shop: ShopSetup; confirm: Confirm; onEditTools: () => void }) {
  const label = tool.name ? `“${tool.name}”` : "this tool library";
  return (
    <>
      <DetailHeader
        name={tool.name}
        placeholder="Tool library name"
        onRename={(name) => shop.updateTool(tool.id, (t) => ({ ...t, name }))}
        onDelete={() => confirm(label, () => void shop.deleteTool(tool.id))}
        deleteLabel="Delete"
      />
      <Row label="Tools">
        <SecondaryButton size="sm" onClick={onEditTools}>
          <Pencil aria-hidden="true" />
          Edit tools
        </SecondaryButton>
      </Row>
      <Row label="Machines">
        <LinkList
          options={shop.machines}
          selected={tool.machine_ids}
          onToggle={(id) => shop.updateTool(tool.id, (t) => ({ ...t, machine_ids: toggleId(t.machine_ids, id) }))}
          empty="Add a machine first."
        />
      </Row>
      <Row label="Materials">
        <LinkList
          options={shop.materials}
          selected={tool.material_ids}
          onToggle={(id) => shop.updateTool(tool.id, (t) => ({ ...t, material_ids: toggleId(t.material_ids, id) }))}
          empty="Add a material first."
        />
      </Row>
    </>
  );
}
