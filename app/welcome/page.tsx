import Image from 'next/image';
import { LinkButton } from '@/components/Buttons/Buttons';
import styles from './welcome.module.css';

/** Shown after the tour ends: the practice workspace is gone, so the user picks a team. */
export default function Welcome() {
  return (
    <main className={styles.backdrop}>
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="welcome-title">
        <Image src="/index/Document.svg" width={36} height={36} alt="" className={styles.mark} />
        <h1 id="welcome-title" className={styles.title}>Set up your team</h1>
        <p className={styles.body}>Create a workspace for your shop, or join one a teammate invited you to.</p>
        <div className={styles.actions}>
          <LinkButton href="/dashboard/settings/newteam" variant="primary" block>Create a team</LinkButton>
          <LinkButton href="/dashboard/settings/jointeam" variant="secondary" block>Join a team</LinkButton>
        </div>
      </section>
    </main>
  );
}
