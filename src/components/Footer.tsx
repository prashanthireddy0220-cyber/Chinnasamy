import React, { useEffect, useState } from 'react';
import { ChevronUp, ExternalLink, Eye } from 'lucide-react';
import { professorData } from '../data/professorData';
import { API_BASE_URL, apiUrl } from '../config/api';
import facePhoto from '../assets/chinnasamy_face.jpg';

const VISITOR_ID_STORAGE_KEY = 'dr_chinnasamy_visitor_id';
const VISITOR_SESSION_COUNTED_KEY = 'dr_chinnasamy_visitor_counted';
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type VisitorState =
  | { status: 'loading' }
  | { status: 'ready'; count: number }
  | { status: 'error' };

let inFlightVisitorFetch: Promise<number | null> | null = null;

function generateUuidV4(): string {
  if (typeof window !== 'undefined' && typeof window.crypto?.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function getOrCreateVisitorId(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && UUID_V4_REGEX.test(existing)) {
      return existing;
    }
    const fresh = generateUuidV4();
    window.localStorage.setItem(VISITOR_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return generateUuidV4();
  }
}

async function fetchDynamicVisitorCount(): Promise<number | null> {
  let alreadyCountedInSession = false;
  try {
    alreadyCountedInSession = window.sessionStorage.getItem(VISITOR_SESSION_COUNTED_KEY) === '1';
  } catch {
    alreadyCountedInSession = false;
  }

  const requestMethod = alreadyCountedInSession ? 'GET' : 'POST';
  const visitorId = alreadyCountedInSession ? undefined : getOrCreateVisitorId();
  const body = requestMethod === 'POST' ? JSON.stringify({ visitorId }) : undefined;

  const doRequest = (url: string, withIncludeCredentials: boolean) =>
    fetch(url, {
      method: requestMethod,
      cache: 'no-store',
      credentials: withIncludeCredentials ? 'include' : 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body
    });

  let res = await doRequest('/api/visitors', false);
  if (res.status === 404 && API_BASE_URL) {
    res = await doRequest(apiUrl('/api/visitors'), true);
  }

  const data = await res.json().catch(() => null);
  if (res.ok && data?.success && typeof data.count === 'number' && Number.isFinite(data.count)) {
    if (requestMethod === 'POST') {
      try {
        window.sessionStorage.setItem(VISITOR_SESSION_COUNTED_KEY, '1');
      } catch {
        // Ignore storage errors in restricted browsing modes
      }
    }
    return data.count;
  }

  return null;
}

export const Footer: React.FC = () => {
  const [visitorState, setVisitorState] = useState<VisitorState>({ status: 'loading' });

  useEffect(() => {
    let isMounted = true;

    if (!inFlightVisitorFetch) {
      inFlightVisitorFetch = fetchDynamicVisitorCount().finally(() => {
        inFlightVisitorFetch = null;
      });
    }

    inFlightVisitorFetch
      .then((count) => {
        if (!isMounted) return;
        if (typeof count === 'number') {
          setVisitorState({ status: 'ready', count });
        } else {
          setVisitorState({ status: 'error' });
        }
      })
      .catch(() => {
        if (isMounted) {
          setVisitorState({ status: 'error' });
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <footer className="bg-slate-100 dark:bg-[#03050c] border-t border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 py-16 relative overflow-hidden transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-10">

        {/* Bio & Core Specialization Row */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-cyan-500 via-blue-500 to-purple-600 p-0.5 shadow-md shadow-cyan-500/30 overflow-hidden shrink-0">
                <img
                  src={facePhoto || professorData.faceUrl}
                  alt={professorData.name}
                  className="w-full h-full rounded-full object-cover object-center"
                />
              </div>

              <div>
                <h3 className="font-sans font-bold text-lg text-slate-900 dark:text-slate-100">
                  Dr. P. Chinnasamy
                </h3>
                <p className="font-mono text-xs text-cyan-700 dark:text-cyan-400 font-semibold">
                  Associate Professor • KARE
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-400 font-light max-w-2xl leading-relaxed">
              Kalasalingam Academy of Research and Education, Tamil Nadu. Specialist in Artificial Intelligence, Cybersecurity, Cryptography, Cloud Access Control, and Intelligent Systems.
            </p>
          </div>

          <div className="font-mono text-[11px] text-cyan-700 dark:text-cyan-300 font-semibold md:text-right shrink-0">
            AI • Cybersecurity • Cryptography • Cloud Security • Blockchain
          </div>
        </div>

        {/* Research Profiles Horizontal Menu */}
        <div className="space-y-3 pt-6 border-t border-slate-200 dark:border-slate-800/80">
          <h4 className="font-mono text-xs text-slate-900 dark:text-slate-200 font-bold uppercase tracking-widest">
            RESEARCH PROFILES
          </h4>

          <nav
            aria-label="Research Profiles"
            className="flex flex-wrap items-center gap-2.5 font-mono text-xs"
          >
            <a
              href={professorData.socialLinks.googleScholar}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 transition-all cursor-pointer shadow-sm"
            >
              <span>Google Scholar</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <a
              href={professorData.socialLinks.orcid}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 transition-all cursor-pointer shadow-sm"
            >
              <span>ORCID Profile</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <a
              href={professorData.socialLinks.scopus}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 transition-all cursor-pointer shadow-sm"
            >
              <span>Scopus Profile</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <a
              href={professorData.socialLinks.webOfScience}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 transition-all cursor-pointer shadow-sm"
            >
              <span>Web of Science (WoS)</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <a
              href={professorData.socialLinks.vidwan}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 transition-all cursor-pointer shadow-sm"
            >
              <span>Vidwan Profile</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <a
              href={professorData.socialLinks.researchGate}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 text-slate-700 dark:text-slate-300 hover:text-cyan-700 dark:hover:text-cyan-300 transition-all cursor-pointer shadow-sm"
            >
              <span>ResearchGate</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>

            <a
              href={professorData.socialLinks.linkedIn}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 hover:border-purple-500/40 text-slate-700 dark:text-slate-300 hover:text-purple-700 dark:hover:text-purple-300 transition-all cursor-pointer shadow-sm"
            >
              <span>LinkedIn Profile</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          </nav>
        </div>

        {/* Bottom Bar, Visitor Counter & Back To Top */}
        <div className="pt-8 border-t border-slate-200 dark:border-slate-800/80 flex flex-col sm:flex-row items-center justify-between gap-4 font-mono text-xs text-slate-500">
          <p className="text-center sm:text-left">© {new Date().getFullYear()} Dr. P. Chinnasamy. All rights reserved.</p>

          <div className="flex flex-wrap items-center justify-center gap-3">
            {/* Dynamic Visitor Counter */}
            <div
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 shadow-sm"
              aria-live="polite"
              title={
                visitorState.status === 'error'
                  ? 'Visitor counter backend storage is currently unavailable'
                  : 'Total unique portfolio visitors'
              }
            >
              <Eye className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">
                Total Visitors:{' '}
                {visitorState.status === 'loading' && (
                  <span className="text-slate-400 dark:text-slate-500 animate-pulse">Loading...</span>
                )}
                {visitorState.status === 'ready' && (
                  <strong className="text-cyan-700 dark:text-cyan-300 font-bold tabular-nums">
                    {visitorState.count.toLocaleString('en-US')}
                  </strong>
                )}
                {visitorState.status === 'error' && (
                  <span className="text-slate-400 dark:text-slate-500">Unavailable</span>
                )}
              </span>
            </div>

            <button
              onClick={scrollToTop}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-cyan-500/40 text-cyan-700 dark:text-cyan-400 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer shadow-sm"
            >
              <span>BACK TO TOP</span>
              <ChevronUp className="w-4 h-4" />
            </button>
          </div>
        </div>

      </div>
    </footer>
  );
};
