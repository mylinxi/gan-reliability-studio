interface ProjectSectionNavProps {
  tabs: Array<{ key: string; label: string; href: string }>;
  activeTab: string;
}

export function ProjectSectionNav({ tabs, activeTab }: ProjectSectionNavProps) {
  return (
    <nav className="project-tab-nav" aria-label="项目详情标签页">
      {tabs.map((tab) => (
        <a key={tab.key} href={tab.href} className={tab.key === activeTab ? "project-tab is-active" : "project-tab"}>
          {tab.label}
        </a>
      ))}
    </nav>
  );
}
