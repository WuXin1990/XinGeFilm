/**
 * 心哥成片台 projects window side bar: the projects (the window's home), ways to start a project on a workbench
 * (the edit, the canvas), and this version at its foot. No account, community news or desktop-download entries:
 * this Studio ships inside 心哥导演台 as a local tool, not as the upstream OpenFilm service.
 */
import React from 'react';
import { House, Shapes } from 'lucide-react';
import { api, type StudioVersion } from '@/api';
import { useLanguage, useT } from '@/i18n';
import { usePlugins } from '@/lib/plugins';
import { markOf } from '@/lib/marks';
import styles from './ProjectsSidebar.module.css';

const ICON = { size: 16, strokeWidth: 1.6, 'aria-hidden': true } as const;

export function ProjectsSidebar({ onPlace, onStart, starting, showAccount = true }: {
  onPlace: () => void;
  /** a new project, opened on this workbench */
  onStart: (workbench: string) => void;
  starting: boolean;
  showAccount?: boolean;
}) {
  const t = useT();
  const language = useLanguage();
  /* the workbenches a project is shown in (the one it opens on, those kept beside it), each a way to start one */
  const starts = usePlugins().filter((p) => p.on && p.workbench && (p.start || p.kept));
  const row = (icon: React.ReactNode, label: string) => (
    <button type="button" className={styles.row} aria-current="page" data-projects-place="projects" onClick={onPlace}>
      {icon}<span>{label}</span>
    </button>
  );
  const start = (workbench: string, icon: React.ReactNode, label: string, note: string) => (
    <button type="button" className={styles.row} title={note} disabled={starting} data-projects-start={workbench} onClick={() => onStart(workbench)}>
      {icon}<span>{label}</span>
    </button>
  );
  return (
    <nav className={styles.side} aria-label={t('projects.sideProjects')}>
      {showAccount ? <LocalCard /> : null}
      <div className={styles.group}>
        {row(<House {...ICON} />, t('projects.sideProjects'))}
      </div>
      <div className={styles.heading}>{t('projects.sideStart')}</div>
      <div className={styles.group}>
        {starts.map((p) => {
          const Mark = markOf(p.icon) ?? Shapes;
          const title = p.title?.[language] ?? p.title?.en ?? p.id;
          return <React.Fragment key={p.id}>{start(p.workbench!, <Mark {...ICON} />, title, t('projects.sideStartOn').replace('{name}', title))}</React.Fragment>;
        })}
      </div>
      <div className={styles.foot}>
        <VersionCard />
      </div>
    </nav>
  );
}


/** Local mode: no account, no sign-in. Projects live in this app's own data folder. */
function LocalCard() {
  return (
    <div className={styles.account} data-projects-account="local">
      <span className={styles.accountText}>
        <strong>心哥成片台</strong>
        <small>本地模式 · 项目保存在本机</small>
      </span>
    </div>
  );
}

/** This version, branded as 心哥成片台; no upstream release notes or update entry. */
function VersionCard() {
  const [info, setInfo] = React.useState<StudioVersion | null>(null);
  React.useEffect(() => { void api.version().then(setInfo).catch(() => {}); }, []);
  if (!info) return null;
  return (
    <div className={styles.version} data-projects-version={info.version}>
      <strong>心哥成片台 {info.version}</strong>
      <small>心哥导演台内置成片引擎</small>
    </div>
  );
}
