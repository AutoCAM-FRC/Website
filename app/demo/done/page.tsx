import Image from 'next/image';
import { LinkButton } from '@/components/Buttons/Buttons';
import styles from '../../welcome/welcome.module.css';

/** Shown when a demo ends on a site where the demo team is deleted at the end of the tour. */
export default function DemoDone() {
  return (
    <main className={styles.backdrop}>
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="demo-done-title">
        <Image src="/index/Document.svg" width={36} height={36} alt="" className={styles.mark} />
        <h1 id="demo-done-title" className={styles.title}>That’s the demo</h1>
        <p className={styles.body}>
          The demo team and its files are deleted. To CAM your own parts, create an account and connect your
          team’s Fusion server.
        </p>
        <div className={styles.actions}>
          <LinkButton href="/signup" variant="primary" block>Create an account</LinkButton>
          <LinkButton href="/login" variant="secondary" block>Sign in</LinkButton>
        </div>
      </section>
    </main>
  );
}
