'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { defaultInputs, demoTools, samples, validateDemo, type DemoInputs, type Sample } from '@/lib/demo/config';
import styles from './demo.module.css';
const steps = ['Choose a part', 'Stock & tools', 'Inspect geometry', 'Review CAM'];
export default function Demo() {
  const [sample, setSample] = useState<Sample>('plate');
  const [step, setStep] = useState(0);
  const [inputs, setInputs] = useState<DemoInputs>({ ...defaultInputs });
  const title = useRef<HTMLHeadingElement>(null);
  const part = samples[sample];
  const issues = validateDemo(sample, inputs);
  function move(next: number) { setStep(next); requestAnimationFrame(() => title.current?.focus()); }
  function choose(next: Sample) { setSample(next); setInputs({ ...defaultInputs }); }
  function field(key: keyof DemoInputs, value: string | boolean) { setInputs(current => ({ ...current, [key]: value })); }
  return <div className={styles.page}>
    <header className={styles.header}><Link href="/" className={styles.brand}>AutoCAM <span> / Demo</span></Link><span className={styles.badge}>Guided demo · Recorded Fusion results</span><Link href="/demo/setup">Try your own parts →</Link></header>
    <main className={styles.main}>
      <div className={styles.intro}><p className={styles.eyebrow}>FROM ROBOT PART TO REVIEWABLE CAM</p><h1>A working example, one step at a time.</h1><p>Use real STEP files from the robot. Check the setup, try a mistake, and inspect the result—no account needed.</p></div>
      <nav className={styles.steps} aria-label="Demo progress">{steps.map((label, index) => <button key={label} disabled={index > step} onClick={() => move(index)} aria-current={index === step ? 'step' : undefined}><span>{index < step ? '✓' : index + 1}</span>{label}</button>)}</nav>
      <div className={styles.layout}>
        <section className={styles.panel} aria-labelledby="demo-step-title">
          <p className={styles.eyebrow}>STEP {step + 1} OF 4</p><h2 id="demo-step-title" ref={title} tabIndex={-1}>{steps[step]}</h2>
          {step === 0 && <><p>Start with a plate or explore four-sided tube machining. Both examples already have material and tooling selected.</p><div className={styles.parts}>{(Object.keys(samples) as Sample[]).map(key => <button key={key} className={styles.part} aria-pressed={sample === key} onClick={() => choose(key)}><Image src={`/demo-assets/${samples[key].slug}.svg`} width={640} height={360} alt={`${samples[key].name} STEP wireframe`} /><strong>{samples[key].name}</strong><span>{samples[key].detail}</span><small>{samples[key].size}</small></button>)}</div><a href={`/demo-assets/${part.slug}.step`} download className={styles.textLink}>Download {part.name.toLowerCase()} STEP ↓</a></>}
          {step === 1 && <><p>The example is preloaded with AL 6061, Laguna IQ, and all {demoTools.length} AluminumIQ tools. Change a value to see how setup mistakes are explained.</p><div className={styles.fields}>
            <label>Material<select value={inputs.material} onChange={e => field('material', e.target.value)}><option>AL 6061</option><option>Polycarb</option></select></label>
            <label>{sample === 'tube' ? 'Wall thickness (in)' : 'Actual stock thickness (in)'}<input type="number" step="0.001" min="0.001" value={inputs.thickness} onChange={e => field('thickness', e.target.value)} /></label>
            {sample === 'plate' && <><label>Sheet width (in)<input type="number" min="0.01" step="0.01" value={inputs.width} onChange={e => field('width', e.target.value)} /></label><label>Sheet length (in)<input type="number" min="0.01" step="0.01" value={inputs.length} onChange={e => field('length', e.target.value)} /></label></>}
          </div><label className={styles.check}><input type="checkbox" checked={inputs.tools} onChange={e => field('tools', e.target.checked)} /> AluminumIQ library · all {demoTools.length} tools selected</label>
          <div className={styles.mistakes}><span>Try a mistake</span><button onClick={() => field('thickness', '0.100')}>Stock too thin</button>{sample === 'plate' && <button onClick={() => setInputs(v => ({ ...v, width: '4', length: '4' }))}>Sheet too small</button>}<button onClick={() => field('tools', false)}>Missing tools</button><button onClick={() => setInputs({ ...defaultInputs })}>Restore preset</button></div>
          <div aria-live="polite" className={issues.length ? styles.errors : styles.ready}>{issues.length ? <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul> : '✓ Example setup is ready to review.'}</div><p className={styles.note}>These are interactive example checks. The walkthrough loads saved results; it does not recalculate CAM when a field changes.</p></>}
          {step === 2 && <><Image className={styles.preview} src={`/demo-assets/${part.slug}.svg`} width={640} height={360} alt={`Isometric wireframe generated from the actual ${part.name} STEP file`} /><p><strong>Geometry from the actual STEP file.</strong> {sample === 'plate' ? 'This flat plate is suitable for the plate workflow. The recorded arrangement used a 24 × 48 in sheet and one setup.' : 'The tube is not a flat plate. Its recorded CAM uses four setups: Top, Right, Bottom, and Left.'}</p><p className={styles.note}>This wireframe shows part geometry, not a collision simulation or a live toolpath preview. Physical stock, workholding, and machine travel still need review.</p></>}
          {step === 3 && <><div className={styles.ready}>✓ Recorded Fusion export · {part.programs.length} programs · {part.setups} {part.setups === 1 ? 'setup' : 'setups'}</div><p>These files came from the verified example run on October 22, 2026. The bundle includes a Fusion review document, NC programs, and a manifest with file checksums.</p><ul className={styles.programs}>{part.programs.map(p => <li key={p.file}><span>{p.setup}</span><strong>{p.operation}</strong></li>)}</ul><p className={styles.note}>Review-only output. Before cutting: review the Fusion document, simulate the paths, and verify your actual machine, post, stock, tools, and fixtures.</p><a className={styles.primary} href={`/demo-assets/${part.slug}-review.zip`} download>Download review bundle ↓</a><div className={styles.next}><h3>Ready for your own part?</h3><p>Use the real upload workflow in your account. Keep your existing setup or create a separate workspace with the example material and tools.</p><Link href="/demo/setup">Set up my own parts →</Link></div></>}
          <div className={styles.actions}>{step > 0 && <button onClick={() => move(step - 1)}>Back</button>}{step < 3 ? <button className={styles.primary} disabled={step === 1 && issues.length > 0} onClick={() => move(step + 1)}>{step === 1 ? 'Inspect the example' : step === 2 ? 'Review recorded CAM' : 'Confirm stock & tools'} →</button> : <button onClick={() => { choose('plate'); move(0); }}>Restart walkthrough</button>}</div>
        </section>
        <aside className={styles.summary}><p className={styles.eyebrow}>YOUR EXAMPLE</p><h2>{part.name}</h2><p>{part.size}</p><dl><div><dt>Material preset</dt><dd>AL 6061</dd></div><div><dt>Machine preset</dt><dd>Laguna IQ</dd></div><div><dt>Tool library</dt><dd>AluminumIQ · {demoTools.length} tools</dd></div><div><dt>Result</dt><dd>{part.programs.length} NC programs + review.f3d</dd></div></dl><details><summary>Inspect the tool preset</summary><ul>{demoTools.map((t, i) => <li key={i}>{t.name}<small>{t.diameter} in diameter · {t.fluteLength} in cutting length</small></li>)}</ul></details><p className={styles.note}>Preset copied from the tested profile. Material is an example assumption, not identified from the STEP file.</p><a href="/demo-assets/aluminum-iq-tools.json" download>Download tool library ↓</a><hr /><Link href="/demo/setup">Try your own STEP file →</Link><p className={styles.note}>Live jobs require sign-in and a connected Fusion runner. The public walkthrough never submits jobs to the working queue.</p></aside>
      </div>
    </main>
  </div>;
}
