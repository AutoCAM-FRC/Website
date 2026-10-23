import type { Metadata } from 'next';
import Demo from './walkthrough';
export const metadata: Metadata = { title: 'AutoCAM · Guided Demo', description: 'Try two real robot parts, explore setup checks, and inspect verified Fusion results.' };
export default function DemoPage() { return <Demo />; }
