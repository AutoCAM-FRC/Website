import styles from "./platestocreate.module.css";
import { Plate } from "@/app/types";
import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";

type PlateField = "width" | "length" | "true_depth";

const FIELDS: ReadonlyArray<{ key: PlateField; label: string }> = [
  { key: "width", label: "Width" },
  { key: "length", label: "Height" },
  { key: "true_depth", label: "Measured thickness" },
];

const DEFAULT_THICKNESS_IN = 0.25;

export default function PlatesToCreate({
  plates,
  setPlates,
  categoryId,
  defaultThickness,
  sectionId,
}: {
  plates: Plate[];
  setPlates: (plates: Plate[]) => void;
  categoryId: number;
  /** Nominal thickness of this material, used as a new plate's starting value. */
  defaultThickness?: number;
  sectionId?: string;
}) {
  const pendingUpdates = useRef<Record<number, Partial<Plate>>>({});
  const saveTimeouts = useRef<Record<number, number>>({});
  const statusTimeouts = useRef<Record<number, number>>({});
  const [saveStatusByPlate, setSaveStatusByPlate] = useState<
    Record<number, "idle" | "saving" | "saved" | "error">
  >({});

  function setPlateStatus(
    plateId: number,
    status: "idle" | "saving" | "saved" | "error"
  ) {
    setSaveStatusByPlate((prev) => {
      if (prev[plateId] === status) return prev;
      return { ...prev, [plateId]: status };
    });
  }

  function queuePlateUpdate(plateId: number, update: Partial<Plate>) {
    if (!Number.isInteger(plateId)) return;
    pendingUpdates.current[plateId] = {
      ...pendingUpdates.current[plateId],
      ...update,
    };
    if (statusTimeouts.current[plateId]) {
      window.clearTimeout(statusTimeouts.current[plateId]);
      delete statusTimeouts.current[plateId];
    }
    setPlateStatus(plateId, "saving");
    if (saveTimeouts.current[plateId]) {
      window.clearTimeout(saveTimeouts.current[plateId]);
    }
    saveTimeouts.current[plateId] = window.setTimeout(async () => {
      const payload = pendingUpdates.current[plateId];
      delete pendingUpdates.current[plateId];
      delete saveTimeouts.current[plateId];
      if (!payload || Object.keys(payload).length === 0) return;
      try {
        const res = await fetch(`/api/plates/${plateId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          setPlateStatus(plateId, "error");
          console.error("Failed to update plate:", await res.text());
          statusTimeouts.current[plateId] = window.setTimeout(() => {
            setPlateStatus(plateId, "idle");
            delete statusTimeouts.current[plateId];
          }, 2500);
          return;
        }
        setPlateStatus(plateId, "saved");
        statusTimeouts.current[plateId] = window.setTimeout(() => {
          setPlateStatus(plateId, "idle");
          delete statusTimeouts.current[plateId];
        }, 2000);
      } catch (err) {
        console.error("Failed to update plate:", err);
        setPlateStatus(plateId, "error");
        statusTimeouts.current[plateId] = window.setTimeout(() => {
          setPlateStatus(plateId, "idle");
          delete statusTimeouts.current[plateId];
        }, 2500);
      }
    }, 400);
  }

  function addPlate() {
    const thickness =
      typeof defaultThickness === "number" && Number.isFinite(defaultThickness)
        ? defaultThickness
        : DEFAULT_THICKNESS_IN;
    setPlates([
      ...plates,
      {
        name: "",
        width: 24,
        length: 48,
        true_depth: thickness,
        category_id: categoryId,
        id: Math.random() * 1000000,
      },
    ]);
  }

  function updateField(index: number, key: PlateField, raw: string) {
    const value = Number(raw);
    const plate = plates[index];
    if (!plate) return;
    setPlates(plates.map((p, i) => (i === index ? { ...p, [key]: value } : p)));
    queuePlateUpdate(plate.id, { [key]: value });
  }

  const statusText = {
    saving: "Saving…",
    saved: "Saved",
    error: "Save failed",
  } as const;

  return (
    <section className={styles.container} id={sectionId} aria-labelledby="plates-to-create-title">
      <div className={styles.header}>
        <h2 id="plates-to-create-title" className={styles.title}>
          Plates to create
        </h2>
        <Button size="sm" onClick={addPlate}>
          <Plus aria-hidden="true" />
          Add plate
        </Button>
      </div>
      {plates.length === 0 ? (
        <p className={styles.empty}>
          Add a plate for each sheet of stock you will cut from. Sizes are in inches.
        </p>
      ) : (
        <ul className={styles.platesList}>
          {plates.map((plate, index) => {
            const status = saveStatusByPlate[plate.id];
            return (
              <li key={plate.id} className={styles.plateItem}>
                <div className={styles.plateName}>
                  <span>Plate {index + 1}</span>
                  {status && status !== "idle" ? (
                    <span
                      className={`${styles.saveStatus} ${
                        status === "error" ? styles.error : ""
                      }`}
                      role={status === "error" ? "alert" : "status"}
                    >
                      {statusText[status]}
                    </span>
                  ) : null}
                </div>
                {FIELDS.map((field) => {
                  const inputId = `plate-${index}-${field.key}`;
                  const value = plate[field.key];
                  return (
                    <div key={field.key} className={styles.field}>
                      <label htmlFor={inputId}>
                        <span className={styles.srOnly}>Plate {index + 1} </span>
                        {field.label}
                      </label>
                      <div className={styles.inputWrap}>
                        <input
                          id={inputId}
                          className="num"
                          type="number"
                          min="0"
                          step={field.key === "true_depth" ? "0.001" : "0.5"}
                          inputMode="decimal"
                          value={Number.isFinite(value) ? value : ""}
                          onChange={(e) => updateField(index, field.key, e.target.value)}
                        />
                        <span className={styles.unit} aria-hidden="true">
                          in
                        </span>
                      </div>
                    </div>
                  );
                })}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
