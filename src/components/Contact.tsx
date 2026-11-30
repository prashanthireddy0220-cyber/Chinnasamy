import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Mail,
  Phone,
  Linkedin,
  Send,
  CheckCircle2,
  AlertCircle,
  MapPin,
  GraduationCap,
  Handshake,
  BookOpen,
  Building2,
  ShieldCheck,
  ArrowRight,
  ExternalLink,
  Sparkles,
  FlaskConical
} from 'lucide-react';
import { professorData } from '../data/professorData';
import { API_BASE_URL, apiUrl } from '../config/api';
import facePhoto from '../assets/chinnasamy_face.jpg';

const SUBJECT_OPTIONS = [
  'Research Collaboration',
  'Ph.D. Supervision',
  'Joint Publications',
  'Institutional Partnership',
  'Keynote / Guest Lecture Invitation',
  'General Academic Inquiry'
];

interface InterestCardItem {
  id: string;
  title: string;
  subtitle: string;
  subjectValue: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  glowClass: string;
  iconBgClass: string;
  activeRingClass: string;
}

const COLLABORATION_INTERESTS: InterestCardItem[] = [
  {
    id: 'research-collab',
    title: 'Research Collaboration',
    subtitle: 'AI, Cryptography & Cloud Security',
    subjectValue: 'Research Collaboration',
    icon: FlaskConical,
    accentClass: 'text-[#20D5F2]',
    glowClass:
      'border-[#20D5F2]/30 hover:border-[#20D5F2]/70 shadow-[0_0_24px_rgba(32,213,242,0.12)] hover:shadow-[0_0_32px_rgba(32,213,242,0.28)]',
    iconBgClass: 'bg-[#20D5F2]/15 border-[#20D5F2]/40 text-[#20D5F2]',
    activeRingClass: 'border-[#20D5F2] ring-1 ring-[#20D5F2]/50 bg-[#20D5F2]/10'
  },
  {
    id: 'phd-supervision',
    title: 'Ph.D. Supervision',
    subtitle: 'Doctoral & Postgrad Mentorship',
    subjectValue: 'Ph.D. Supervision',
    icon: GraduationCap,
    accentClass: 'text-[#A855F7]',
    glowClass:
      'border-[#A855F7]/30 hover:border-[#A855F7]/70 shadow-[0_0_24px_rgba(168,85,247,0.12)] hover:shadow-[0_0_32px_rgba(168,85,247,0.28)]',
    iconBgClass: 'bg-[#A855F7]/15 border-[#A855F7]/40 text-[#A855F7]',
    activeRingClass: 'border-[#A855F7] ring-1 ring-[#A855F7]/50 bg-[#A855F7]/10'
  },
  {
    id: 'joint-publications',
    title: 'Joint Publications',
    subtitle: 'SCI / IEEE / Scopus Co-Authorship',
    subjectValue: 'Joint Publications',
    icon: BookOpen,
    accentClass: 'text-[#4388FF]',
    glowClass:
      'border-[#4388FF]/30 hover:border-[#4388FF]/70 shadow-[0_0_24px_rgba(67,136,255,0.12)] hover:shadow-[0_0_32px_rgba(67,136,255,0.28)]',
    iconBgClass: 'bg-[#4388FF]/15 border-[#4388FF]/40 text-[#4388FF]',
    activeRingClass: 'border-[#4388FF] ring-1 ring-[#4388FF]/50 bg-[#4388FF]/10'
  },
  {
    id: 'institutional-partnership',
    title: 'Institutional Partnership',
    subtitle: 'Funded Grants, MoUs & Labs',
    subjectValue: 'Institutional Partnership',
    icon: Building2,
    accentClass: 'text-emerald-400',
    glowClass:
      'border-emerald-500/30 hover:border-emerald-400/70 shadow-[0_0_24px_rgba(16,185,129,0.12)] hover:shadow-[0_0_32px_rgba(16,185,129,0.28)]',
    iconBgClass: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-400',
    activeRingClass: 'border-emerald-400 ring-1 ring-emerald-400/50 bg-emerald-500/10'
  }
];

export const Contact: React.FC = () => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: 'Research Collaboration',
    researchArea: '',
    message: ''
  });
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const isSubmittingRef = useRef(false);

  const handleSelectInterest = (subjectValue: string) => {
    setFormData(prev => ({ ...prev, subject: subjectValue }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    const { name, email, subject, researchArea, message } = formData;
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedSubject = subject.trim();
    const trimmedResearchArea = researchArea.trim();
    const trimmedMessage = message.trim();

    if (!trimmedName || !trimmedEmail || !trimmedSubject || !trimmedMessage) {
      setStatus('error');
      setErrorMsg('All required fields (Name, Email, Subject, Message) must be completed.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(trimmedEmail)) {
      setStatus('error');
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    isSubmittingRef.current = true;
    setStatus('submitting');
    setErrorMsg('');

    const composedMessage = trimmedResearchArea
      ? `Research Area: ${trimmedResearchArea}\n\n${trimmedMessage}`
      : trimmedMessage;

    const payload = JSON.stringify({
      name: trimmedName,
      email: trimmedEmail,
      subject: trimmedSubject,
      researchArea: trimmedResearchArea,
      message: composedMessage
    });

    try {
      let res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload
      });

      if (res.status === 404 && API_BASE_URL) {
        res = await fetch(apiUrl('/api/contact'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload
        });
      }

      const data = await res.json().catch(() => null);

      if (res.ok && data?.success) {
        setStatus('success');
        setFormData({
          name: '',
          email: '',
          subject: 'Research Collaboration',
          researchArea: '',
          message: ''
        });
      } else {
        setStatus('error');
        setErrorMsg(
          data?.error || 'Unable to send your message right now. Please try again later.'
        );
      }
    } catch {
      setStatus('error');
      setErrorMsg(
        'Network error while sending your message. Please check your connection and try again.'
      );
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <section
      id="contact"
      className="py-20 sm:py-24 relative bg-[#050811] text-[#F5F7FF] transition-colors duration-300 overflow-hidden"
    >
      {/* Subtle Background Cyber Grid & Neon Ambient Glows */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#20D5F208_1px,transparent_1px),linear-gradient(to_bottom,#20D5F208_1px,transparent_1px)] bg-[size:4rem_4rem] pointer-events-none" />
      <div className="absolute -top-24 left-1/4 w-96 h-96 bg-[#20D5F2]/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/2 right-1/5 w-96 h-96 bg-[#4388FF]/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 left-1/3 w-96 h-96 bg-[#A855F7]/10 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-10 sm:space-y-12">

        {/* =========================================================================
            1. TOP HERO SECTION
        ========================================================================= */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="relative rounded-3xl bg-gradient-to-br from-[#0D1425] via-[#091022] to-[#080C1A] border border-[#20D5F2]/25 p-6 sm:p-10 lg:p-12 shadow-[0_20px_60px_rgba(5,8,16,0.9),0_0_40px_rgba(32,213,242,0.08)] overflow-hidden"
        >
          {/* Decorative corner glow */}
          <div className="absolute top-0 right-0 w-72 h-72 bg-gradient-to-bl from-[#20D5F2]/15 via-[#A855F7]/10 to-transparent rounded-full blur-2xl pointer-events-none" />

          <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-8 lg:gap-10 relative z-10">
            {/* Hero Left Copy & CTA */}
            <div className="lg:col-span-7 space-y-5 text-center lg:text-left flex flex-col items-center lg:items-start">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#20D5F2]/10 border border-[#20D5F2]/35 text-[#20D5F2] text-xs font-semibold tracking-widest uppercase shadow-[0_0_15px_rgba(32,213,242,0.18)]">
                <Sparkles className="w-3.5 h-3.5" />
                GET IN TOUCH
              </div>

              <h2 className="text-3xl sm:text-5xl lg:text-5xl font-extrabold tracking-tight leading-tight text-white">
                Let&apos;s Collaborate on{' '}
                <span className="bg-gradient-to-r from-[#20D5F2] via-[#38BDF8] to-[#4388FF] bg-clip-text text-transparent">
                  Research
                </span>
              </h2>

              <p className="text-[#91A0BA] text-sm sm:text-base lg:text-lg font-normal leading-relaxed max-w-2xl">
                Open to funded interdisciplinary research collaborations, Ph.D. scholar supervision, high-impact joint publications in AI, Cybersecurity, Cryptography &amp; Cloud Systems, and international institutional partnerships.
              </p>

              <div className="pt-1">
                <a
                  href={`mailto:${professorData.email}?subject=${encodeURIComponent('Research Collaboration Inquiry')}`}
                  className="inline-flex items-center gap-2.5 px-6 sm:px-7 py-3.5 rounded-2xl bg-gradient-to-r from-[#20D5F2] via-[#4388FF] to-[#A855F7] text-slate-950 font-bold text-xs sm:text-sm tracking-wider uppercase shadow-[0_0_25px_rgba(32,213,242,0.35)] hover:shadow-[0_0_38px_rgba(32,213,242,0.55)] hover:-translate-y-0.5 transition-all duration-300"
                >
                  <Mail className="w-4 h-4 shrink-0" />
                  <span>Email for Collaboration</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </a>
              </div>
            </div>

            {/* Hero Right Research Handshake & Graduation-Cap Illustration */}
            <div className="lg:col-span-5 flex items-center justify-center">
              <div className="relative w-64 h-56 sm:w-72 sm:h-64 flex items-center justify-center">
                {/* Ambient Outer Orbital Rings */}
                <div className="absolute inset-4 rounded-full border border-[#20D5F2]/25 animate-spin-slow" />
                <div className="absolute inset-9 rounded-full border border-dashed border-[#A855F7]/35" />
                <div className="absolute inset-0 bg-gradient-to-tr from-[#20D5F2]/15 via-[#4388FF]/15 to-[#A855F7]/15 rounded-full blur-2xl pointer-events-none" />

                {/* Central Vector Research Illustration */}
                <div className="relative z-10 w-48 h-48 sm:w-52 sm:h-52 rounded-3xl bg-[#070B18]/90 border border-[#20D5F2]/35 shadow-[0_0_35px_rgba(32,213,242,0.2)] flex flex-col items-center justify-center p-5 backdrop-blur-md">
                  <svg
                    viewBox="0 0 180 140"
                    className="w-full h-full drop-shadow-[0_0_12px_rgba(32,213,242,0.35)]"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-label="Research collaboration handshake and academic graduation cap illustration"
                  >
                    <defs>
                      <linearGradient id="contactCapGrad" x1="20" y1="12" x2="160" y2="65" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#20D5F2" />
                        <stop offset="50%" stopColor="#4388FF" />
                        <stop offset="100%" stopColor="#A855F7" />
                      </linearGradient>
                      <linearGradient id="contactHandGrad" x1="35" y1="65" x2="145" y2="125" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#38BDF8" />
                        <stop offset="100%" stopColor="#818CF8" />
                      </linearGradient>
                    </defs>

                    {/* Constellation Nodes */}
                    <circle cx="22" cy="36" r="3" fill="#20D5F2" opacity="0.8" />
                    <circle cx="158" cy="32" r="3" fill="#A855F7" opacity="0.8" />
                    <circle cx="24" cy="112" r="2.5" fill="#4388FF" opacity="0.7" />
                    <circle cx="156" cy="112" r="2.5" fill="#20D5F2" opacity="0.7" />
                    <path d="M22 36L52 24M158 32L128 24M24 112L52 96M156 112L128 96" stroke="#20D5F2" strokeOpacity="0.28" strokeWidth="1.2" strokeDasharray="3 3" />

                    {/* Graduation Cap */}
                    <path d="M90 14L138 33L90 52L42 33L90 14Z" fill="url(#contactCapGrad)" fillOpacity="0.22" stroke="url(#contactCapGrad)" strokeWidth="2.4" strokeLinejoin="round" />
                    <path d="M63 42V55C63 59.5 75 64 90 64C105 64 117 59.5 117 55V42" stroke="#20D5F2" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M134 35V55" stroke="#A855F7" strokeWidth="2.2" strokeLinecap="round" />
                    <circle cx="134" cy="57" r="3" fill="#A855F7" />

                    {/* Research Handshake */}
                    <path d="M36 90L58 76L78 88L94 76C99 72 106 72 111 76L124 86L144 90" stroke="url(#contactHandGrad)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M52 105L74 118C79 121 85 120 89 116L94 111" stroke="#20D5F2" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M128 105L106 118C101 121 95 120 91 116L84 109" stroke="#A855F7" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M74 96L83 104M83 91L93 100M93 87L103 96" stroke="#F5F7FF" strokeWidth="2.2" strokeLinecap="round" />
                  </svg>

                  {/* Floating Badge Icons */}
                  <div className="absolute -top-3 -right-3 p-2.5 rounded-2xl bg-[#0D1425] border border-[#20D5F2]/50 shadow-[0_0_20px_rgba(32,213,242,0.35)] text-[#20D5F2]">
                    <GraduationCap className="w-5 h-5" />
                  </div>
                  <div className="absolute -bottom-3 -left-3 p-2.5 rounded-2xl bg-[#0D1425] border border-[#A855F7]/50 shadow-[0_0_20px_rgba(168,85,247,0.35)] text-[#A855F7]">
                    <Handshake className="w-5 h-5" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        {/* =========================================================================
            MAIN SPLIT LAYOUT: LEFT PROFILE CARD + RIGHT INTERESTS & ENQUIRY FORM
        ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

          {/* =======================================================================
              2. LEFT PROFILE CARD
          ======================================================================= */}
          <motion.aside
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="lg:col-span-4 p-6 sm:p-8 rounded-3xl bg-[#0D1425]/95 backdrop-blur-xl border border-[#20D5F2]/30 shadow-[0_20px_50px_rgba(5,8,16,0.85),0_0_30px_rgba(32,213,242,0.08)] space-y-6"
          >
            {/* Circular Profile Photo & Identity */}
            <div className="flex flex-col items-center text-center space-y-3">
              <div className="relative w-28 h-28 rounded-full p-1 bg-gradient-to-tr from-[#20D5F2] via-[#4388FF] to-[#A855F7] shadow-[0_0_30px_rgba(32,213,242,0.35)] overflow-hidden">
                <img
                  src={facePhoto || professorData.faceUrl}
                  alt={professorData.name}
                  className="w-full h-full rounded-full object-cover object-center bg-[#050811]"
                />
              </div>

              <div className="space-y-1">
                <h3 className="text-2xl font-extrabold text-white tracking-tight">
                  {professorData.name}
                </h3>
                <p className="text-sm font-semibold text-[#20D5F2] tracking-wide">
                  {professorData.designation}
                </p>
              </div>

              <p className="text-xs sm:text-sm text-[#91A0BA] leading-relaxed">
                Department of Computer Science and Engineering
                <br />
                <span className="text-slate-200 font-medium">{professorData.institution}</span>
              </p>
            </div>

            {/* Direct Contact Details */}
            <div className="space-y-3 pt-4 border-t border-slate-800/80">
              <div className="p-3.5 rounded-2xl bg-[#070B18] border border-[#20D5F2]/25 flex items-center gap-3">
                <div className="p-2 rounded-xl bg-[#20D5F2]/10 text-[#20D5F2] shrink-0">
                  <Mail className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block font-semibold">
                    Email
                  </span>
                  <a
                    href={`mailto:${professorData.email}`}
                    className="text-xs sm:text-sm text-cyan-300 font-semibold hover:underline truncate block"
                  >
                    {professorData.email}
                  </a>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#070B18] border border-[#4388FF]/25 flex items-center gap-3">
                <div className="p-2 rounded-xl bg-[#4388FF]/10 text-[#4388FF] shrink-0">
                  <Phone className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block font-semibold">
                    Phone
                  </span>
                  <a
                    href={`tel:+91${professorData.phone}`}
                    className="text-xs sm:text-sm text-blue-300 font-semibold hover:underline block"
                  >
                    +91 {professorData.phone}
                  </a>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#070B18] border border-[#A855F7]/25 flex items-center gap-3">
                <div className="p-2 rounded-xl bg-[#A855F7]/10 text-[#A855F7] shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 block font-semibold">
                    Location
                  </span>
                  <span className="text-xs sm:text-sm text-slate-200 font-semibold block">
                    {professorData.location}
                  </span>
                </div>
              </div>
            </div>

            {/* CONNECT WITH ME Section */}
            <div className="space-y-3 pt-4 border-t border-slate-800/80">
              <span className="text-xs text-[#91A0BA] uppercase tracking-widest block font-bold">
                CONNECT WITH ME
              </span>

              <div className="grid grid-cols-2 gap-3">
                <a
                  href={`mailto:${professorData.email}`}
                  className="py-3 px-3 rounded-xl bg-[#070B18] border border-[#20D5F2]/35 text-cyan-300 hover:bg-[#20D5F2]/15 hover:border-[#20D5F2] hover:-translate-y-0.5 text-xs font-bold flex items-center justify-center gap-2 transition-all duration-300 shadow-sm"
                >
                  <Mail className="w-4 h-4 shrink-0" />
                  <span>Email</span>
                </a>

                <a
                  href={`tel:+91${professorData.phone}`}
                  className="py-3 px-3 rounded-xl bg-[#070B18] border border-[#4388FF]/35 text-blue-300 hover:bg-[#4388FF]/15 hover:border-[#4388FF] hover:-translate-y-0.5 text-xs font-bold flex items-center justify-center gap-2 transition-all duration-300 shadow-sm"
                >
                  <Phone className="w-4 h-4 shrink-0" />
                  <span>Call</span>
                </a>

                <a
                  href={professorData.socialLinks.linkedIn}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-3 px-3 rounded-xl bg-[#070B18] border border-[#A855F7]/35 text-purple-300 hover:bg-[#A855F7]/15 hover:border-[#A855F7] hover:-translate-y-0.5 text-xs font-bold flex items-center justify-center gap-2 transition-all duration-300 shadow-sm"
                >
                  <Linkedin className="w-4 h-4 shrink-0" />
                  <span>LinkedIn</span>
                </a>

                <a
                  href={professorData.socialLinks.orcid}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-3 px-3 rounded-xl bg-[#070B18] border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/15 hover:border-emerald-400 hover:-translate-y-0.5 text-xs font-bold flex items-center justify-center gap-2 transition-all duration-300 shadow-sm"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>ORCID</span>
                </a>
              </div>
            </div>
          </motion.aside>

          {/* =======================================================================
              RIGHT COLUMN: 3. COLLABORATION INTERESTS + 4. ENQUIRY FORM
          ======================================================================= */}
          <div className="lg:col-span-8 space-y-6">

            {/* 3. Right Collaboration Interests — Four Glowing Cards in One Horizontal Row */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: 0.05 }}
              className="space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-widest text-[#20D5F2] font-bold">
                  COLLABORATION INTERESTS
                </span>
                <span className="text-[11px] text-[#91A0BA] hidden sm:inline">
                  Select a focus area to prefill the inquiry subject
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {COLLABORATION_INTERESTS.map((item) => {
                  const Icon = item.icon;
                  const isSelected = formData.subject === item.subjectValue;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectInterest(item.subjectValue)}
                      className={`text-left p-4 rounded-2xl bg-[#0D1425]/95 backdrop-blur-xl border transition-all duration-300 hover:-translate-y-1 cursor-pointer flex flex-col justify-between gap-3 ${
                        isSelected ? item.activeRingClass : item.glowClass
                      }`}
                    >
                      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${item.iconBgClass}`}>
                        <Icon className="w-5 h-5" />
                      </div>

                      <div className="space-y-1">
                        <h4 className={`text-sm font-bold leading-snug ${item.accentClass}`}>
                          {item.title}
                        </h4>
                        <p className="text-[11px] text-[#91A0BA] leading-relaxed">
                          {item.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.div>

            {/* 4. Right Enquiry Form (Directly below Collaboration Interests) */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: 0.1 }}
              className="p-6 sm:p-8 rounded-3xl bg-[#0D1425]/95 backdrop-blur-xl border border-[#4388FF]/30 shadow-[0_20px_50px_rgba(5,8,16,0.85),0_0_30px_rgba(67,136,255,0.08)] space-y-6"
            >
              <div className="space-y-1">
                <h3 className="text-xl sm:text-2xl font-extrabold text-white">
                  Send a Research Enquiry
                </h3>
                <p className="text-xs sm:text-sm text-[#91A0BA]">
                  Complete the form below to reach Dr. P. Chinnasamy directly via email.
                </p>
              </div>

              {status === 'success' && (
                <div className="p-4 rounded-2xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 text-xs sm:text-sm flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  <span>Message sent successfully! Dr. Chinnasamy will respond to your query soon.</span>
                </div>
              )}

              {status === 'error' && (
                <div className="p-4 rounded-2xl bg-rose-950/80 border border-rose-500/40 text-rose-300 text-xs sm:text-sm flex items-center gap-3">
                  <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="contact-name"
                      className="text-xs text-[#91A0BA] block mb-1.5 uppercase font-semibold tracking-wider"
                    >
                      Your Name *
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="Prof. / Dr. / Researcher Name"
                      className="w-full px-4 py-3 rounded-2xl bg-[#070B18] border border-slate-700/80 focus:border-[#20D5F2] focus:ring-1 focus:ring-[#20D5F2]/40 text-slate-100 text-sm focus:outline-none placeholder-slate-500 transition-colors"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="contact-email"
                      className="text-xs text-[#91A0BA] block mb-1.5 uppercase font-semibold tracking-wider"
                    >
                      Email Address *
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      placeholder="your.email@university.edu"
                      className="w-full px-4 py-3 rounded-2xl bg-[#070B18] border border-slate-700/80 focus:border-[#20D5F2] focus:ring-1 focus:ring-[#20D5F2]/40 text-slate-100 text-sm focus:outline-none placeholder-slate-500 transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="contact-subject"
                      className="text-xs text-[#91A0BA] block mb-1.5 uppercase font-semibold tracking-wider"
                    >
                      Subject *
                    </label>
                    <select
                      id="contact-subject"
                      value={formData.subject}
                      onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                      className="w-full px-4 py-3 rounded-2xl bg-[#070B18] border border-slate-700/80 focus:border-[#20D5F2] focus:ring-1 focus:ring-[#20D5F2]/40 text-slate-100 text-sm focus:outline-none transition-colors cursor-pointer"
                    >
                      {SUBJECT_OPTIONS.map((option) => (
                        <option key={option} value={option} className="bg-[#0D1425] text-slate-100">
                          {option}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="contact-research-area"
                      className="text-xs text-[#91A0BA] block mb-1.5 uppercase font-semibold tracking-wider"
                    >
                      Research Area
                    </label>
                    <input
                      id="contact-research-area"
                      type="text"
                      list="contact-research-areas"
                      value={formData.researchArea}
                      onChange={(e) => setFormData({ ...formData, researchArea: e.target.value })}
                      placeholder="e.g. AI, Cybersecurity, Cloud Security"
                      className="w-full px-4 py-3 rounded-2xl bg-[#070B18] border border-slate-700/80 focus:border-[#20D5F2] focus:ring-1 focus:ring-[#20D5F2]/40 text-slate-100 text-sm focus:outline-none placeholder-slate-500 transition-colors"
                    />
                    <datalist id="contact-research-areas">
                      {professorData.researchAreas.map((area) => (
                        <option key={area} value={area} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="contact-message"
                    className="text-xs text-[#91A0BA] block mb-1.5 uppercase font-semibold tracking-wider"
                  >
                    Message *
                  </label>
                  <textarea
                    id="contact-message"
                    rows={4}
                    value={formData.message}
                    onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                    placeholder="Share details of your research proposal, supervision inquiry, or academic event..."
                    className="w-full px-4 py-3 rounded-2xl bg-[#070B18] border border-slate-700/80 focus:border-[#20D5F2] focus:ring-1 focus:ring-[#20D5F2]/40 text-slate-100 text-sm focus:outline-none resize-none placeholder-slate-500 transition-colors"
                  />
                </div>

                {/* Confidentiality Note */}
                <div className="p-3.5 rounded-2xl bg-[#070B18]/80 border border-slate-800 flex items-center gap-2.5 text-xs text-[#91A0BA]">
                  <ShieldCheck className="w-4 h-4 text-[#20D5F2] shrink-0" />
                  <span>
                    Confidentiality assured: All research proposals and academic inquiries are handled privately and routed directly to Dr. P. Chinnasamy.
                  </span>
                </div>

                {/* Gradient Send Message Button */}
                <button
                  type="submit"
                  disabled={status === 'submitting'}
                  className="w-full py-4 rounded-2xl bg-gradient-to-r from-[#20D5F2] via-[#4388FF] to-[#A855F7] hover:opacity-95 text-slate-950 font-bold text-xs sm:text-sm tracking-widest uppercase transition-all shadow-[0_0_25px_rgba(32,213,242,0.3)] hover:shadow-[0_0_35px_rgba(32,213,242,0.5)] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {status === 'submitting' ? 'SENDING MESSAGE...' : 'SEND MESSAGE'}
                </button>
              </form>
            </motion.div>
          </div>
        </div>

      </div>
    </section>
  );
};
