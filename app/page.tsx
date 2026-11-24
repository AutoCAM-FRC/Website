"use client";
import {Header} from "@/components/Auth/Header";
import styles from "./page.module.css";
import { motion } from "framer-motion";
import Image from "next/image";
import Link from "next/link";
import { Users, Wrench, Zap } from "lucide-react";
import HeroBackground from "@/components/HeroBackground/HeroBackground";
import { buttonClass } from "@/components/Buttons/Buttons";


function DashboardPreview() {
  return (
    <div className={styles.previewFrame}>
      <Image
        src="/index/workspace-parts.png"
        alt="The AutoCAM workspace: parts, plates, and assignment panels"
        width={700}
        height={340}
        sizes="(max-width: 900px) 90vw, 560px"
        className={styles.previewImage}
      />
    </div>
  );
}

export default function Home() {
  return (
    <div id={styles.container}>
      <HeroBackground />

      <Header />

      {/* Hero Section */}
      <section id={styles.heroSection}>
        <h1 id={styles.mainHeading}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
          >
            the <span className={styles.mainHeadingLargeText}>Future</span> of{" "}
            <span className={styles.mainHeadingLargeText}>FRC&apos;s</span>
          </motion.div>
        </h1>
        <h1 id={styles.secondaryHeading}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.15, duration: 0.4 }}
          >
            <span className={styles.secondarytextGradient}>
              Computer-Aided Manufacturing
            </span>
          </motion.div>
        </h1>
        <motion.p
          className={styles.heroLede}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.25, duration: 0.4 }}
        >
          Upload STEP parts, arrange them on plates, and get reviewed Fusion 360
          toolpaths for your FRC team.
        </motion.p>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        >
          <Link href="/demo" className={buttonClass({ variant: "primary", size: "lg" }, styles.heroCta)}>
            Try the demo
          </Link>
        </motion.div>
      </section>

      {/* About Section */}
      <section id={styles.aboutSection}>
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className={styles.aboutContent}
        >
          <div className={styles.aboutText}>
            <h2 className={styles.sectionTitle}>What is AutoCAM?</h2>
            <p className={styles.aboutDescription}>
              AutoCAM is a revolutionary platform designed specifically for
              FIRST Robotics Competition (FRC) teams. It streamlines the
              manufacturing process by automating CAM (Computer-Aided
              Manufacturing) toolpath generation directly from your CAD designs.
            </p>
            <p className={styles.aboutDescription}>
              Born from the challenges faced during competition season, AutoCAM
              eliminates hours of manual CAM programming, allowing teams to
              focus on what matters most—building winning robots. Our platform
              integrates seamlessly with Fusion 360, providing instant toolpaths
              for plates, box tubes, and complex parts.
            </p>
            <ul className={styles.aboutFeatures} aria-label="Highlights">
              <li className={styles.featureItem}>
                <Zap className={styles.featureIcon} size={18} aria-hidden />
                <span>Instant toolpath generation</span>
              </li>
              <li className={styles.featureItem}>
                <Users className={styles.featureIcon} size={18} aria-hidden />
                <span>Team collaboration</span>
              </li>
              <li className={styles.featureItem}>
                <Wrench className={styles.featureIcon} size={18} aria-hidden />
                <span>Fusion 360 integration</span>
              </li>
            </ul>
          </div>
          <div className={styles.aboutImageContainer}>
            <DashboardPreview />
          </div>
        </motion.div>
      </section>

      {/* Team Section */}
      <section id={styles.teamSection}>
        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        >
          <h2 className={styles.sectionTitle}>Meet the Team</h2>
        </motion.div>

        <div className={styles.teamGrid}>
          {/* Zachariah Sharma */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.4, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
            className={styles.teamCard}
          >
            <div className={styles.teamImageContainer}>
              <div className={styles.teamImagePlaceholder}>
                <span>ZS</span>
              </div>
            </div>
            <h3 className={styles.teamName}>Zachariah Sharma</h3>
            <p className={styles.teamRole}>Lead Developer, Designer, and Creator</p>
            <div className={styles.teamDivider} />
            <ul className={styles.teamContributions}>
              <li>
                Designed and developed the entire web interface from scratch
              </li>
              <li>
                Built the Fusion 360 AutoCAM integration from the ground up
              </li>
              <li>Developed plate and box tube workflow components</li>
              <li>Implemented responsive UI/UX across the platform</li>
            </ul>
          </motion.div>

          {/* Ishan Karmakar */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.4, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className={styles.teamCard}
          >
            <div className={styles.teamImageContainer}>
              <div className={styles.teamImagePlaceholder}>
                <span>IK</span>
              </div>
            </div>
            <h3 className={styles.teamName}>Ishan Karmakar</h3>
            <p className={styles.teamRole}>Lead Backend Architect</p>
            <div className={styles.teamDivider} />
            <ul className={styles.teamContributions}>
              <li>Architected the entire backend API infrastructure</li>
              <li>Built comprehensive OpenAPI documentation system</li>
              <li>Developed authentication and team management APIs</li>
              <li>Created database schemas and migration systems</li>
              <li>Implemented secure API key and permissions system</li>
            </ul>
          </motion.div>
        </div>
      </section>

      {/* Footer */}
      <footer id={styles.footer}>
        <p>© {new Date().getFullYear()} AutoCAM. Built for the FRC community.</p>
      </footer>
    </div>
  );
}
