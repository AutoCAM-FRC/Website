"use client";
import {Header} from "@/components/Auth/Header";
import styles from "./page.module.css";
import { motion } from "framer-motion";
import HeroBackground from "@/components/HeroBackground/HeroBackground";
import localFont from "next/font/local";

const zalando = localFont({
  src: "../public/index/ZalandoSansExpanded-VariableFont_wght.ttf",
  variable: "--font-zalando",
});
// Served from the repo (app/fonts, OFL) so the build needs no Google fetch.
const roboto = localFont({
  src: "./fonts/roboto-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-roboto",
  display: "swap",
});

function DashboardPreview() {
  return (
    <div className={styles.dashboardPreview}>
      {/* Window chrome */}
      <div className={styles.previewChrome}>
        <div className={styles.previewDots}>
          <span className={styles.dotRed} />
          <span className={styles.dotYellow} />
          <span className={styles.dotGreen} />
        </div>
        <span className={styles.previewUrl}>autocam.app/dashboard</span>
      </div>

      {/* Dashboard content */}
      <div className={styles.previewContent}>
        {/* Sidebar */}
        <div className={styles.previewSidebar}>
          <div className={styles.previewLogo} />
          <div className={styles.previewNavItem} />
          <div className={styles.previewNavItem} />
          <div className={styles.previewNavItem} />
          <div className={styles.previewNavItem} />
        </div>

        {/* Main area */}
        <div className={styles.previewMain}>
          {/* Cards grid */}
          <div className={styles.previewCards}>
            <div className={styles.previewCard}>
              <div className={styles.previewCardHeader} />
              <div className={styles.previewCardBody}>
                <div className={styles.previewLine} />
                <div className={styles.previewLine} />
              </div>
              <div className={styles.previewCardButton} />
            </div>
            <div className={styles.previewCard}>
              <div className={styles.previewCardHeader} />
              <div className={styles.previewCardBody}>
                <div className={styles.previewLine} />
                <div className={styles.previewLine} />
              </div>
              <div className={styles.previewCardButton} />
            </div>
            <div className={styles.previewCard}>
              <div className={styles.previewCardHeader} />
              <div className={styles.previewCardBody}>
                <div className={styles.previewLine} />
                <div className={styles.previewLine} />
              </div>
              <div className={styles.previewCardButton} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div
      className={zalando.variable + " " + roboto.variable}
      id={styles.container}
    >
      <HeroBackground />

      <Header />

      {/* Hero Section */}
      <section id={styles.heroSection}>
        <h1 id={styles.mainHeading}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5 }}
          >
            the <span className={styles.mainHeadingLargeText}>Future</span> of{" "}
            <span className={styles.mainHeadingLargeText}>FRC&apos;s</span>
          </motion.div>
        </h1>
        <h1 id={styles.secondaryHeading}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.5 }}
          >
            <span className={styles.secondarytextGradient}>
              Computer-Aided Manufacturing
            </span>
          </motion.div>
        </h1>
      </section>

      {/* About Section */}
      <section id={styles.aboutSection}>
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 0.4 }}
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
            <div className={styles.aboutFeatures}>
              <div className={styles.featureItem}>
                <span className={styles.featureIcon}>⚡</span>
                <span>Instant Toolpath Generation</span>
              </div>
              <div className={styles.featureItem}>
                <span className={styles.featureIcon}>🤝</span>
                <span>Team Collaboration</span>
              </div>
              <div className={styles.featureItem}>
                <span className={styles.featureIcon}>🔧</span>
                <span>Fusion 360 Integration</span>
              </div>
            </div>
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
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 0.4 }}
        >
          <h2 className={styles.sectionTitle}>Meet the Team</h2>
          <p className={styles.teamSubtitle}>The developers behind AutoCAM</p>
        </motion.div>

        <div className={styles.teamGrid}>
          {/* Zachariah Sharma */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.1 }}
            transition={{ duration: 0.5, delay: 0.1 }}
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
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.1 }}
            transition={{ duration: 0.5, delay: 0.2 }}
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
        <p>© 2025 AutoCAM. Built for the FRC community.</p>
      </footer>
    </div>
  );
}
