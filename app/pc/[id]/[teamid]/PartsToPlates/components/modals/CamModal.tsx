"use client";

import { useId } from "react";
import { Button } from "@/components/Buttons/Buttons";
import styles from "../../partstoplates.module.css";
import { classNames } from "../helpers";
import { WorkspaceModal } from "./WorkspaceModal";
import { ArrangePreview } from "./ArrangePreview";

type CamModalProps = {
  open: boolean;
  loading: boolean;
  error: string | null;
  machines: Array<{ id: number; name: string }>;
  selectedMachineId: number | null;
  camFileUrl: string | null;
  camFileType: "image" | "pdf" | "other" | null;
  onClose: () => void;
  onSelectMachine: (machineId: number) => void;
  onSubmit: () => void;
  availableTools: Array<{
    id: string;
    name: string;
    libraryId: number;
    libraryName: string;
  }>;
  selectedToolIds: string[];
  onToggleTool: (toolId: string) => void;
  onToggleToolLibrary: (toolIds: string[]) => void;
  arrangeDimensions: { width: number; length: number } | null;
  trueDepthValue: string;
  trueDepthStatus: "idle" | "saving" | "saved" | "error";
  onTrueDepthChange: (value: string) => void;
};

type ToolGroup = {
  libraryId: number;
  libraryName: string;
  tools: Array<{
    id: string;
    name: string;
  }>;
};

function groupTools(
  tools: CamModalProps["availableTools"]
): Array<ToolGroup> {
  const groups: ToolGroup[] = [];
  const groupIndex = new Map<number, number>();
  for (const tool of tools) {
    const existingIndex = groupIndex.get(tool.libraryId);
    if (existingIndex == null) {
      groupIndex.set(tool.libraryId, groups.length);
      groups.push({
        libraryId: tool.libraryId,
        libraryName: tool.libraryName,
        tools: [{ id: tool.id, name: tool.name }],
      });
      continue;
    }
    groups[existingIndex].tools.push({ id: tool.id, name: tool.name });
  }
  return groups;
}

export function CamModal({
  open,
  loading,
  error,
  machines,
  selectedMachineId,
  camFileUrl,
  camFileType,
  onClose,
  onSelectMachine,
  onSubmit,
  availableTools,
  selectedToolIds,
  onToggleTool,
  onToggleToolLibrary,
  arrangeDimensions,
  trueDepthValue,
  trueDepthStatus,
  onTrueDepthChange,
}: CamModalProps) {
  const toolGroups = groupTools(availableTools);
  const depthId = useId();
  const trueDepthStatusText =
    trueDepthStatus === "saving"
      ? "Saving…"
      : trueDepthStatus === "saved"
      ? "Saved"
      : trueDepthStatus === "error"
      ? "Save failed"
      : "";
  const canStart =
    !loading &&
    selectedMachineId != null &&
    availableTools.length > 0 &&
    selectedToolIds.length > 0;

  return (
    <WorkspaceModal
      open={open}
      tourTarget
      wide
      title="Start CAM"
      onClose={onClose}
      footerStart={
        canStart || loading ? null : (
          <span>
            {selectedMachineId == null
              ? "Choose a machine."
              : "Choose at least one tool."}
          </span>
        )
      }
      footer={
        <>
          <Button onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="primary" onClick={onSubmit} disabled={!canStart}>
            Start CAM
          </Button>
        </>
      }
    >
                <div className={styles.camModalMain}>
                  <div className={styles.camModalScreenshot}>
                    <ArrangePreview loading={loading} url={camFileUrl} type={camFileType} />
                  </div>
                  {arrangeDimensions ? (
                    <div className={styles.camModalMetaCard}>
                      <div className={styles.camModalMetaRow}>
                        <span className={styles.camModalMetaLabel}>
                          Plate size
                        </span>
                        <span className={`${styles.camModalMetaValue} num`}>
                          {arrangeDimensions.width} × {arrangeDimensions.length} in
                        </span>
                      </div>
                      <div className={styles.camModalMetaRow}>
                        <label htmlFor={depthId} className={styles.camModalMetaLabel}>
                          Measured thickness
                        </label>
                        <div className={styles.camModalDepthControl}>
                          <input
                            id={depthId}
                            type="number"
                            min="0"
                            step="0.001"
                            className={styles.camModalDepthInput}
                            value={trueDepthValue}
                            onChange={(e) => onTrueDepthChange(e.target.value)}
                          />
                          <span className={styles.camModalMetaLabel}>in</span>
                          {trueDepthStatusText ? (
                            <span
                              className={`${styles.camModalDepthStatus} ${
                                trueDepthStatus === "saved"
                                  ? styles.camModalDepthStatusSaved
                                  : trueDepthStatus === "error"
                                  ? styles.camModalDepthStatusError
                                  : ""
                              }`}
                            >
                              {trueDepthStatusText}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : null}
                  <div className={styles.camModalControls}>
                    <span className={styles.camModalLabel}>Machine</span>
                    {machines.length === 0 ? (
                      <div className={styles.camModalPlaceholder}>
                        {loading
                          ? "Loading machines…"
                          : "No plate-capable machines configured for this team."}
                      </div>
                    ) : (
                      <div
                        className={styles.machineGrid}
                        role="radiogroup"
                        aria-label="Machine selection"
                      >
                        {machines.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            role="radio"
                            aria-checked={selectedMachineId === m.id}
                            className={classNames(
                              styles.machineOption,
                              selectedMachineId === m.id &&
                                styles.machineOptionSelected
                            )}
                            onClick={() => onSelectMachine(m.id)}
                            disabled={loading}
                          >
                            {m.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className={styles.camModalSide}>
                  <div className={styles.camModalControls}>
                    <span className={styles.camModalLabel}>Tools</span>
                    {availableTools.length === 0 ? (
                      <div className={styles.camModalPlaceholder}>
                        No tools match this machine and material. Add tools in
                        team settings under Fusion inputs.
                      </div>
                    ) : (
                      <div className={styles.camModalToolList}>
                        {toolGroups.map((group) => {
                          const toolIds = group.tools.map((tool) => tool.id);
                          const selectedCount = group.tools.filter((tool) =>
                            selectedToolIds.includes(tool.id)
                          ).length;
                          const allSelected =
                            toolIds.length > 0 &&
                            selectedCount === toolIds.length;
                          const someSelected =
                            selectedCount > 0 && !allSelected;
                          return (
                            <div
                              key={group.libraryId}
                              className={styles.camModalToolGroup}
                            >
                              <div className={styles.camModalToolGroupHeader}>
                                <div className={styles.camModalToolGroupTitle}>
                                  <span>{group.libraryName}</span>
                                  <span
                                    className={styles.camModalToolGroupCount}
                                  >
                                    {selectedCount}/{toolIds.length} selected
                                  </span>
                                </div>
                                <label
                                  className={styles.camModalToolGroupToggle}
                                >
                                  <input
                                    type="checkbox"
                                    checked={allSelected}
                                    ref={(input) => {
                                      if (input) {
                                        input.indeterminate =
                                          someSelected && !allSelected;
                                      }
                                    }}
                                    onChange={() => onToggleToolLibrary(toolIds)}
                                    disabled={loading || toolIds.length === 0}
                                  />
                                  <span>
                                    {allSelected ? "Clear all" : "Select all"}
                                  </span>
                                </label>
                              </div>
                              <div className={styles.camModalToolGroupList}>
                                {group.tools.map((tool) => (
                                  <label
                                    key={tool.id}
                                    className={styles.camModalToolOption}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={selectedToolIds.includes(tool.id)}
                                      onChange={() => onToggleTool(tool.id)}
                                      disabled={loading}
                                    />
                                    <span>{tool.name}</span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
      {error ? (
        <p className={styles.camModalError} role="alert">
          {error}
        </p>
      ) : null}
    </WorkspaceModal>
  );
}
