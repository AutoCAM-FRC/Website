import { motion } from "framer-motion";
import type { PlatesJob } from "@/app/types";

export type PlateJobRun = {
  arrange: PlatesJob;
  cam?: PlatesJob;
};

export function classNames(
  ...classes: Array<string | false | null | undefined>
): string {
  return classes.filter(Boolean).join(" ");
}

export function buildPlateJobRuns(jobs: PlatesJob[]): PlateJobRun[] {
  // Queue positions disappear after a claim; stable IDs preserve the history order.
  const sorted = [...jobs].sort((a,b)=>a.id-b.id);
  const runs: PlateJobRun[] = [];
  for (const job of sorted) {
    if (job.kind === "arrange") {runs.push({arrange:job});continue;}
    if (job.kind !== "cam") continue;
    const reference=(job.payload as {arrange_job_id?:number}|undefined)?.arrange_job_id;
    const target=reference!==undefined?runs.find(run=>run.arrange.id===reference&&!run.cam):runs.find(run=>!run.cam);
    if(target){target.cam=job;continue;}
    const arrangement=reference!==undefined?sorted.find(candidate=>candidate.kind==='arrange'&&candidate.id===reference):undefined;
    if(arrangement)runs.push({arrange:arrangement,cam:job});
    else runs.push({arrange:job}); // Preserve older orphaned records for review.
  }

  return runs;
}

export function MotionPath() {
  return (
    <motion.svg
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 0,
      }}
    >
      <motion.rect
        x=".5"
        y=".5"
        width="calc(100% - 1px)"
        height="calc(100% - 1px)"
        rx="10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeDasharray="10 8"
        animate={{ strokeDashoffset: [0, -36] }}
        transition={{
          duration: 1.2,
          ease: "linear",
          repeat: Infinity,
        }}
      />
    </motion.svg>
  );
}
