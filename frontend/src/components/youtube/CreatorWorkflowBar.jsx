import React from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { Clapperboard, FilePenLine, Film, Send, Smartphone } from 'lucide-react';
import { PATHS } from '../../routes/paths';

export default function CreatorWorkflowBar({ activeStep = 'video', videoType = 'Video', prefixEntries = [] }) {
  const inRouter = useInRouterContext();
  const mappedCount = prefixEntries.filter((entry) => entry.person && entry.person !== '不編輯').length;
  const reelsDoneCount = prefixEntries.filter(
    (entry) => entry.person && entry.person !== '不編輯' && entry.reelsDone
  ).length;
  const stagingPath = videoType === 'Shorts' ? PATHS.youtubeShortsStaging : PATHS.youtubeVideoStaging;

  const steps = [
    { id: 'video', label: '① YT 正片', to: PATHS.youtubeVideoDrafts, icon: Clapperboard },
    { id: 'shorts', label: '② YT Shorts', to: PATHS.youtubeShortsDrafts, icon: Smartphone },
    { id: 'staging', label: '③ 草稿公開', to: stagingPath, icon: FilePenLine },
    { id: 'cleanup', label: '④ 清理 To-Post', to: PATHS.youtubePublishCleanup, icon: Send },
    { id: 'reels', label: '⑤ Reels／Sheet 文案', to: PATHS.sheetCopy, icon: Film },
  ];

  return (
    <nav className="glass-panel creator-workflow-bar" aria-label="跨平台創作批次流程">
      <div className="creator-workflow-steps">
        {steps.map((step) => {
          const Icon = step.icon;
          const active = activeStep === step.id;
          const className = `creator-workflow-step${active ? ' is-active' : ''}`;
          return inRouter ? (
            <Link key={step.id} to={step.to} className={className} aria-current={active ? 'step' : undefined}>
              <Icon size={15} aria-hidden="true" />
              <span>{step.label}</span>
            </Link>
          ) : (
            <a key={step.id} href={step.to} className={className} aria-current={active ? 'step' : undefined}>
              <Icon size={15} aria-hidden="true" />
              <span>{step.label}</span>
            </a>
          );
        })}
      </div>
      {prefixEntries.length > 0 && (
        <div className="creator-workflow-batch-summary">
          <span className="badge badge-info">
            本批前綴：已對應 {mappedCount} / {prefixEntries.length} 支
          </span>
          {mappedCount > 0 && (
            <span className="badge badge-connected">
              Reels 完成 {reelsDoneCount} / {mappedCount}
            </span>
          )}
        </div>
      )}
    </nav>
  );
}
