import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode, GitBranch } from 'lucide-react';
import type { RepoFileEntry } from '../types';

interface RepositoryViewProps {
  files: RepoFileEntry[];
  targetRemote: string;
  initialFilePath?: string | null;
}

export function RepositoryView({ files, targetRemote, initialFilePath }: RepositoryViewProps) {
  const [selectedPath, setSelectedPath] = useState<string>(initialFilePath || 'pom.xml');
  const [fileContent, setFileContent] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'file' | 'git' | null>(null);

  useEffect(() => {
    if (initialFilePath) {
      setSelectedPath(initialFilePath);
    } else if (files.length > 0 && !files.some((f) => f.path === selectedPath)) {
      setSelectedPath(files[0].path);
    }
  }, [initialFilePath, files, selectedPath]);

  useEffect(() => {
    if (!selectedPath) return;
    let cancelled = false;
    setLoadingFile(true);
    fetch(`/api/repo/file?path=${encodeURIComponent(selectedPath)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) {
          setFileContent(data.content || '');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingFile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPath]);

  const gitCommands = [
    'unzip Billing-API-Test-Automation-Framework.zip -d Billing-API-Test-Automation-Framework',
    'cd Billing-API-Test-Automation-Framework',
    'git init -b main',
    'git add .',
    'git commit -m "Build Billing API Test Automation Framework (35 TestNG/REST Assured/JDBC tests + Dockerized Jenkins)"',
    `git remote add origin ${targetRemote}`,
    'git push -u origin main',
  ].join('\n');

  const handleCopy = async (text: string, key: 'file' | 'git') => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const activeFile = files.find((f) => f.path === selectedPath);

  return (
    <div className="space-y-6">
      {/* GitHub Export & Push Guidance Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <GitBranch className="w-3.5 h-3.5 text-slate-700" />
              <span className="font-mono text-slate-700">{targetRemote}</span>
            </div>
            <h2 className="mt-1 text-base font-semibold text-slate-900">
              Export & Push Complete Java Repository to GitHub
            </h2>
            <p className="mt-1 text-xs text-slate-600 max-w-3xl leading-relaxed">
              This sandbox does not hold your GitHub personal access token or SSH key, so it cannot authenticate a direct
              push to GitHub on your behalf. Download the complete, self-contained {files.length}-file repository ZIP below
              and run these commands locally to push directly to your repository.
            </p>
          </div>
          <a
            href="/api/repo/download.zip"
            download="Billing-API-Test-Automation-Framework.zip"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download Repository (.zip)
          </a>
        </div>

        <div className="bg-slate-950 rounded-md border border-slate-800 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono">Push to GitHub (bash / terminal)</span>
            <button
              type="button"
              onClick={() => handleCopy(gitCommands, 'git')}
              className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              {copiedKey === 'git' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'git' ? 'Copied' : 'Copy Commands'}
            </button>
          </div>
          <pre className="p-3.5 text-xs font-mono text-slate-100 leading-relaxed overflow-x-auto">{gitCommands}</pre>
        </div>
      </div>

      {/* File Tree + Code Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900">Repository Files</span>
            <span className="font-mono tabular-nums text-slate-500">{files.length} files</span>
          </div>
          <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
            {files.map((file) => {
              const isSelected = file.path === selectedPath;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                    isSelected ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <FileCode className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-slate-300' : 'text-slate-400'}`} />
                    <span className="font-mono truncate">{file.path}</span>
                  </span>
                  <span className={`font-mono tabular-nums shrink-0 ${isSelected ? 'text-slate-300' : 'text-slate-400'}`}>
                    {file.lines}L
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 bg-slate-950 rounded-lg border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-slate-100 truncate">{selectedPath}</span>
              {activeFile && (
                <span className="text-slate-400 font-mono tabular-nums whitespace-nowrap">
                  · {activeFile.lines} lines · {(activeFile.size / 1024).toFixed(1)} KB
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => handleCopy(fileContent, 'file')}
              className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === 'file' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'file' ? 'Copied' : 'Copy File'}
            </button>
          </div>
          <div className="max-h-[600px] overflow-auto">
            {loadingFile ? (
              <div className="p-6 text-xs font-mono text-slate-400">Loading source file...</div>
            ) : (
              <pre className="p-4 text-xs font-mono text-slate-100 leading-relaxed">
                {fileContent.split('\n').map((line, i) => (
                  <div key={i} className="flex">
                    <span className="select-none w-10 pr-4 text-right text-slate-600 tabular-nums shrink-0">
                      {i + 1}
                    </span>
                    <span className="whitespace-pre">{line}</span>
                  </div>
                ))}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
