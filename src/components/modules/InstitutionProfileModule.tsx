import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  MapPin,
  Phone,
  Mail,
  Globe,
  UserCheck,
  Upload,
  Trash2,
  Save,
  FilePenLine,
  Award,
  Calendar,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { useEMS } from '../../context/EMSContext';
import { InstitutionType } from '../../types';
import { getInstitutionCrestInitials } from '../../utils/academicCalculations';
import { isSafeMediaUri } from '../../utils/customTemplateRenderer';
import {
  estimateDataUrlBinaryBytes,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_IMAGE_UPLOAD_KB,
  validateImageUploadFile,
} from '../../utils/imageUploadPolicy';

interface InstitutionProfileModuleProps {
  onOpenDocumentDesigner?: () => void;
}

const INSTITUTION_TYPES: InstitutionType[] = [
  'School',
  'International School',
  'College',
  'University',
];

const CURRENCY_OPTIONS = ['PKR', 'USD', 'GBP', 'AED', 'SAR', 'EUR'];

export const InstitutionProfileModule: React.FC<InstitutionProfileModuleProps> = ({
  onOpenDocumentDesigner,
}) => {
  const { currentInstitution, updateInstitutionProfile, addToast } = useEMS();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState(currentInstitution.name || '');
  const [code, setCode] = useState(currentInstitution.code || '');
  const [type, setType] = useState<InstitutionType>(currentInstitution.type || 'School');
  const [curriculum, setCurriculum] = useState(currentInstitution.curriculum || '');
  const [tagline, setTagline] = useState(currentInstitution.tagline || '');
  const [affiliationCode, setAffiliationCode] = useState(currentInstitution.affiliationCode || '');
  const [logoUrl, setLogoUrl] = useState(currentInstitution.logoUrl || '');
  const [logoUrlInput, setLogoUrlInput] = useState(
    currentInstitution.logoUrl && /^https?:\/\//i.test(currentInstitution.logoUrl)
      ? currentInstitution.logoUrl
      : ''
  );

  const [principalName, setPrincipalName] = useState(currentInstitution.principalName || '');
  const [principalPhone, setPrincipalPhone] = useState(currentInstitution.principalPhone || '');
  const [phone, setPhone] = useState(currentInstitution.phone || '');
  const [email, setEmail] = useState(currentInstitution.email || '');
  const [website, setWebsite] = useState(currentInstitution.website || '');
  const [address, setAddress] = useState(currentInstitution.address || '');

  const [activeAcademicYear, setActiveAcademicYear] = useState(
    currentInstitution.activeAcademicYear || '2026-27'
  );
  const [activeTerm, setActiveTerm] = useState(currentInstitution.activeTerm || 'Spring Term');
  const [currency, setCurrency] = useState(currentInstitution.currency || 'PKR');
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  // Sync form state when switching active institution (e.g., Super Admin inspecting another campus)
  useEffect(() => {
    setName(currentInstitution.name || '');
    setCode(currentInstitution.code || '');
    setType(currentInstitution.type || 'School');
    setCurriculum(currentInstitution.curriculum || '');
    setTagline(currentInstitution.tagline || '');
    setAffiliationCode(currentInstitution.affiliationCode || '');
    setLogoUrl(currentInstitution.logoUrl || '');
    setLogoUrlInput(
      currentInstitution.logoUrl && /^https?:\/\//i.test(currentInstitution.logoUrl)
        ? currentInstitution.logoUrl
        : ''
    );
    setPrincipalName(currentInstitution.principalName || '');
    setPrincipalPhone(currentInstitution.principalPhone || '');
    setPhone(currentInstitution.phone || '');
    setEmail(currentInstitution.email || '');
    setWebsite(currentInstitution.website || '');
    setAddress(currentInstitution.address || '');
    setActiveAcademicYear(currentInstitution.activeAcademicYear || '2026-27');
    setActiveTerm(currentInstitution.activeTerm || 'Spring Term');
    setCurrency(currentInstitution.currency || 'PKR');
    setLogoError(null);
    setIsDirty(false);
  }, [currentInstitution.id]);

  const markDirty = () => {
    if (!isDirty) setIsDirty(true);
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError(null);

    const validation = validateImageUploadFile(file);
    if (!validation.valid) {
      setLogoError(validation.message);
      addToast({
        type: 'error',
        title: validation.title,
        message: validation.message,
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 320;
          let targetW = img.width;
          let targetH = img.height;
          if (targetW > maxDim || targetH > maxDim) {
            const ratio = Math.min(maxDim / targetW, maxDim / targetH);
            targetW = Math.max(1, Math.round(targetW * ratio));
            targetH = Math.max(1, Math.round(targetH * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setLogoError('Unable to process logo image in this browser.');
            return;
          }
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          // Keep output strictly <= 100 KB binary payload
          let dataUri = canvas.toDataURL('image/png');
          if (estimateDataUrlBinaryBytes(dataUri) > MAX_IMAGE_UPLOAD_BYTES) {
            dataUri = canvas.toDataURL('image/jpeg', 0.85);
          }
          if (estimateDataUrlBinaryBytes(dataUri) > MAX_IMAGE_UPLOAD_BYTES) {
            dataUri = canvas.toDataURL('image/jpeg', 0.65);
          }
          if (estimateDataUrlBinaryBytes(dataUri) > MAX_IMAGE_UPLOAD_BYTES) {
            const msg = `Processed logo still exceeds the ${MAX_IMAGE_UPLOAD_KB} KB maximum size limit. Please upload a smaller image.`;
            setLogoError(msg);
            addToast({ type: 'error', title: 'Image Exceeds 100 KB Limit', message: msg });
            return;
          }
          setLogoUrl(dataUri);
          setLogoUrlInput('');
          markDirty();
        } catch {
          setLogoError('Could not process the selected image file.');
        }
      };
      img.onerror = () => setLogoError('The selected file is not a valid image.');
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleApplyLogoUrl = () => {
    const trimmed = logoUrlInput.trim();
    if (!trimmed) {
      setLogoUrl('');
      setLogoError(null);
      markDirty();
      return;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      setLogoError('Logo URL must start with https:// or http://');
      return;
    }
    setLogoError(null);
    setLogoUrl(trimmed);
    markDirty();
  };

  const handleRemoveLogo = () => {
    setLogoUrl('');
    setLogoUrlInput('');
    setLogoError(null);
    markDirty();
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedCode = code.trim();
    if (!trimmedName) {
      addToast({
        type: 'error',
        title: 'Institution Name Required',
        message: 'Please enter the official institution name before saving.',
      });
      return;
    }
    if (!trimmedCode) {
      addToast({
        type: 'error',
        title: 'Campus Code Required',
        message: 'Please enter a short campus code (e.g. OAK-01).',
      });
      return;
    }
    if (logoUrl && !isSafeMediaUri(logoUrl)) {
      setLogoError('Logo must be a valid uploaded image or https:// image URL.');
      return;
    }

    const res = updateInstitutionProfile(currentInstitution.id, {
      name: trimmedName,
      code: trimmedCode,
      type,
      curriculum: curriculum.trim(),
      tagline: tagline.trim(),
      affiliationCode: affiliationCode.trim(),
      logoUrl: logoUrl.trim(),
      principalName: principalName.trim(),
      principalPhone: principalPhone.trim(),
      phone: phone.trim(),
      email: email.trim(),
      website: website.trim(),
      address: address.trim(),
      activeAcademicYear: activeAcademicYear.trim() || '2026-27',
      activeTerm: activeTerm.trim() || 'Spring Term',
      currency,
    });

    if (res.success) {
      setIsDirty(false);
    } else {
      addToast({
        type: 'error',
        title: 'Could Not Save Profile',
        message: res.message,
      });
    }
  };

  const hasValidLogo = isSafeMediaUri(logoUrl);
  const crestInitials = getInstitutionCrestInitials(name || currentInstitution.name || 'EMS');

  if (!currentInstitution?.id) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center">
        <Building2 className="w-10 h-10 text-slate-400 mx-auto mb-3" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">No Institution Selected</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Select an active institution from the top switcher to manage its profile and branding.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSaveProfile} className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Institution Profile & Branding
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Configure official logo, campus location, and principal contact details used across challans, marksheets, and certificates.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {onOpenDocumentDesigner && (
            <button
              type="button"
              onClick={onOpenDocumentDesigner}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FilePenLine className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Open Document Designer</span>
            </button>
          )}
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <Save className="w-4 h-4" />
            <span>{isDirty ? 'Save Profile Changes' : 'Save Profile'}</span>
          </button>
        </div>
      </div>

      {/* Live Letterhead Preview Card */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Live Letterhead & Document Header Preview
          </span>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {affiliationCode || code || 'EMS'} • {activeAcademicYear}
          </span>
        </div>

        <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-800 flex items-center justify-center overflow-hidden shrink-0">
              {hasValidLogo ? (
                <img
                  src={logoUrl}
                  alt={name || 'Institution logo'}
                  className="w-full h-full object-contain bg-white p-1"
                />
              ) : (
                <span className="text-lg font-extrabold text-white tracking-tight">
                  {crestInitials}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">
                {name || 'Institution Name'}
              </h2>
              {tagline && (
                <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400 truncate mt-0.5">
                  {tagline}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-md">{address || 'Campus address not set'}</span>
                </span>
                {phone && (
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Phone className="w-3.5 h-3.5 shrink-0" />
                    <span>{phone}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="md:text-right border-t md:border-t-0 pt-3 md:pt-0 border-slate-200 dark:border-slate-800 shrink-0">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Principal Office
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
              {principalName || 'Principal Name Not Set'}
            </div>
            <div className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
              {principalPhone || phone || 'No direct number configured'}
            </div>
          </div>
        </div>
      </div>

      {/* Main Editor Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Logo Upload & Campus Identity */}
        <div className="lg:col-span-5 space-y-6">
          {/* Logo Upload Panel */}
          <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Institution Logo & Crest
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Automatically mapped to <code className="font-mono text-indigo-600 dark:text-indigo-400">{'{{institution.logo}}'}</code>
                </p>
              </div>
              {hasValidLogo && (
                <button
                  type="button"
                  onClick={handleRemoveLogo}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-4">
              <div className="w-24 h-24 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-center overflow-hidden shrink-0">
                {hasValidLogo ? (
                  <img
                    src={logoUrl}
                    alt="Campus Logo"
                    className="w-full h-full object-contain p-1.5 bg-white"
                  />
                ) : (
                  <div className="text-center px-2">
                    <div className="text-base font-extrabold text-slate-400">{crestInitials}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">Default Crest</div>
                  </div>
                )}
              </div>

              <div className="flex-1 space-y-2.5 min-w-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLogoFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Logo Image (Max {MAX_IMAGE_UPLOAD_KB} KB)</span>
                </button>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Max upload size: <strong>{MAX_IMAGE_UPLOAD_KB} KB</strong> (PNG, JPG, or WebP; resized cleanly up to 320×320px for printing).
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Or use hosted logo URL (HTTPS)
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={logoUrlInput}
                  onChange={e => setLogoUrlInput(e.target.value)}
                  placeholder="https://school.edu/assets/logo.png"
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleApplyLogoUrl}
                  className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0"
                >
                  Apply
                </button>
              </div>
            </div>

            {logoError && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{logoError}</span>
              </div>
            )}
          </section>

          {/* Academic & Financial Defaults */}
          <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Academic Session & Currency
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Active Academic Year
                </label>
                <input
                  type="text"
                  value={activeAcademicYear}
                  onChange={e => {
                    setActiveAcademicYear(e.target.value);
                    markDirty();
                  }}
                  placeholder="2026-27"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Active Term
                </label>
                <input
                  type="text"
                  value={activeTerm}
                  onChange={e => {
                    setActiveTerm(e.target.value);
                    markDirty();
                  }}
                  placeholder="Spring Term"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Billing Currency
                </label>
                <select
                  value={currency}
                  onChange={e => {
                    setCurrency(e.target.value);
                    markDirty();
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  {CURRENCY_OPTIONS.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Official Identity, Location & Principal Details */}
        <div className="lg:col-span-7 space-y-6">
          {/* General Identity */}
          <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                General Institution Details
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Official Institution Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => {
                    setName(e.target.value);
                    markDirty();
                  }}
                  placeholder="e.g. Oakridge International School"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Campus Code <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={code}
                  onChange={e => {
                    setCode(e.target.value);
                    markDirty();
                  }}
                  placeholder="OAK-01"
                  className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Institution Type
                </label>
                <select
                  value={type}
                  onChange={e => {
                    setType(e.target.value as InstitutionType);
                    markDirty();
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                >
                  {INSTITUTION_TYPES.map(t => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Affiliation / Registration Number
                </label>
                <div className="relative">
                  <Award className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={affiliationCode}
                    onChange={e => {
                      setAffiliationCode(e.target.value);
                      markDirty();
                    }}
                    placeholder="e.g. BISE-REG-2049"
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Curriculum Framework
                </label>
                <input
                  type="text"
                  value={curriculum}
                  onChange={e => {
                    setCurriculum(e.target.value);
                    markDirty();
                  }}
                  placeholder="National Curriculum / Cambridge"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Institution Tagline / Motto
                </label>
                <input
                  type="text"
                  value={tagline}
                  onChange={e => {
                    setTagline(e.target.value);
                    markDirty();
                  }}
                  placeholder="e.g. Excellence in Scholarship & Character"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            </div>
          </section>

          {/* Leadership & Location */}
          <section className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Principal Contact & Campus Location
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Principal / Head of Institution Name
                </label>
                <input
                  type="text"
                  value={principalName}
                  onChange={e => {
                    setPrincipalName(e.target.value);
                    markDirty();
                  }}
                  placeholder="e.g. Dr. Tariq Mehmood"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Principal Phone Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={principalPhone}
                    onChange={e => {
                      setPrincipalPhone(e.target.value);
                      markDirty();
                    }}
                    placeholder="+92 300 8421190"
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Campus Office Phone
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={phone}
                    onChange={e => {
                      setPhone(e.target.value);
                      markDirty();
                    }}
                    placeholder="+92 42 3571 0044"
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Official Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={email}
                    onChange={e => {
                      setEmail(e.target.value);
                      markDirty();
                    }}
                    placeholder="info@institution.edu.pk"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Official Website
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={website}
                    onChange={e => {
                      setWebsite(e.target.value);
                      markDirty();
                    }}
                    placeholder="https://www.institution.edu.pk"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Campus Location / Street Address
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <textarea
                    rows={3}
                    value={address}
                    onChange={e => {
                      setAddress(e.target.value);
                      markDirty();
                    }}
                    placeholder="Plot 14, Education Avenue, Sector F-7, City"
                    className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 resize-none"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  Changes sync directly to custom Fee Challans, Marksheets, Student ID Cards, and Certificates.
                </span>
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors cursor-pointer shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Changes</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </form>
  );
};
