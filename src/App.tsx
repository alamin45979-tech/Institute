import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import type { User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { createDefaultPlatformLandingConfig } from './lib/defaults';
import { LanguageProvider, useLanguage } from './lib/i18n';
import {
  clearAllPortalSessionState,
  loadSupportInstituteId,
  saveSupportInstituteId,
} from './lib/sessionRestore';
import type { Institute, InstituteMember, PlatformLandingConfig } from './types/portal';
import {
  parseVerifyParamsFromLocation,
  type VerifyParams,
} from './components/ResultVerifyPage';

const PortalWorkspace = lazy(() =>
  import('./components/PortalWorkspace').then((m) => ({ default: m.PortalWorkspace }))
);
const SuperAdminConsole = lazy(() =>
  import('./components/SuperAdminConsole').then((m) => ({ default: m.SuperAdminConsole }))
);
const PublicLinkPortal = lazy(() =>
  import('./components/PublicLinkPortal').then((m) => ({ default: m.PublicLinkPortal }))
);
const ResultVerifyPage = lazy(() =>
  import('./components/ResultVerifyPage').then((m) => ({ default: m.ResultVerifyPage }))
);

type PublicRoute = { mode: 'pay' | 'admission'; slug: string } | null;

function parsePublicRouteFromLocation(): PublicRoute {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const paySlug = params.get('pay')?.trim();
  if (paySlug) return { mode: 'pay', slug: paySlug };
  const admSlug = params.get('admission')?.trim();
  if (admSlug) return { mode: 'admission', slug: admSlug };
  return null;
}

function stripScreenQueryFromUrl() {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.searchParams.has('screen')) {
    url.searchParams.delete('screen');
    const qs = url.searchParams.toString();
    window.history.replaceState(window.history.state, '', `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`);
  }
}

interface FirebaseRuntime {
  authMod: typeof import('firebase/auth');
  fbMod: typeof import('./lib/firebase');
  portalMod: typeof import('./services/portalService');
}

let firebaseRuntimePromise: Promise<FirebaseRuntime> | null = null;
function loadFirebaseRuntime(): Promise<FirebaseRuntime> {
  if (!firebaseRuntimePromise) {
    firebaseRuntimePromise = Promise.all([
      import('firebase/auth'),
      import('./lib/firebase'),
      import('./services/portalService'),
    ]).then(([authMod, fbMod, portalMod]) => ({ authMod, fbMod, portalMod }));
  }
  return firebaseRuntimePromise;
}

const LANDING_CACHE_KEY = 'ip_landing_cfg_v1';
const SESSION_HINT_KEY = 'ip_has_session_v1';

function readCachedLandingConfig(): PlatformLandingConfig {
  const fallback: PlatformLandingConfig = {
    ...createDefaultPlatformLandingConfig(),
    updatedByUid: 'system',
  };
  try {
    const raw = window.localStorage.getItem(LANDING_CACHE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PlatformLandingConfig>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

function readSessionHint(): boolean {
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionHint(active: boolean) {
  try {
    if (active) window.localStorage.setItem(SESSION_HINT_KEY, '1');
    else window.localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

function PortalApp() {
  const { tx } = useLanguage();
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(() => parsePublicRouteFromLocation());
  const [verifyParams, setVerifyParams] = useState<VerifyParams | null>(() =>
    parseVerifyParamsFromLocation()
  );
  const [hasInitialSessionHint] = useState(() => readSessionHint());
  const [authReady, setAuthReady] = useState(() => !hasInitialSessionHint);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [forceInstituteModeKey, setForceInstituteModeKey] = useState(0);

  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [institutes, setInstitutes] = useState<Institute[]>([]);
  const [loadingInstitutes, setLoadingInstitutes] = useState(false);

  const [activeInstitute, setActiveInstitute] = useState<Institute | null>(null);
  const [activeMember, setActiveMember] = useState<InstituteMember | null>(null);
  const [isSupportMode, setIsSupportMode] = useState(false);
  const [landingConfig, setLandingConfig] = useState<PlatformLandingConfig>(readCachedLandingConfig);

  const isSupportModeRef = { current: isSupportMode };
  isSupportModeRef.current = isSupportMode;
  const preserveNextAuthErrorRef = useRef(false);

  const refreshSuperAdminData = useCallback(async () => {
    setLoadingInstitutes(true);
    try {
      const { portalMod } = await loadFirebaseRuntime();
      const list = await portalMod.listAllInstitutes();
      setInstitutes(list);
    } finally {
      setLoadingInstitutes(false);
    }
  }, []);

  const syncSignedInUser = useCallback(
    async (user: User, portalMod: FirebaseRuntime['portalMod']) => {
      const superAdminFlag = portalMod.isSuperAdminUser(user);
      setIsSuperAdmin(superAdminFlag);

      if (superAdminFlag) {
        writeSessionHint(true);
        // Trigger data load in background so Super Admin Console appears immediately
        void portalMod.ensureUserProfile(user).catch(() => undefined);
        const savedSupportId = loadSupportInstituteId();
        if (savedSupportId) {
          void portalMod
            .getInstituteById(savedSupportId)
            .then((inst) => {
              if (inst) {
                setActiveInstitute(inst);
                setActiveMember(null);
                setIsSupportMode(true);
              } else {
                saveSupportInstituteId(null);
                void refreshSuperAdminData();
              }
            })
            .catch(() => {
              void refreshSuperAdminData();
            });
        } else {
          void refreshSuperAdminData();
        }
        return;
      }

      const profile = await portalMod.ensureUserProfile(user);
      if (profile.activeInstituteId) {
        const [inst, mem] = await Promise.all([
          portalMod.getInstituteById(profile.activeInstituteId),
          portalMod.getMemberRecord(profile.activeInstituteId, user.uid),
        ]);
        if (inst && mem && mem.active) {
          writeSessionHint(true);
          setActiveInstitute(inst);
          setActiveMember(mem);
          setIsSupportMode(false);
          return;
        }
      }
      writeSessionHint(false);
      setActiveInstitute(null);
      setActiveMember(null);
    },
    [refreshSuperAdminData]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePop = (event: PopStateEvent) => {
      setPublicRoute(parsePublicRouteFromLocation());
      if (isSupportModeRef.current && !event.state?.supportMode) {
        saveSupportInstituteId(null);
        setActiveInstitute(null);
        setIsSupportMode(false);
        stripScreenQueryFromUrl();
        void refreshSuperAdminData();
      }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, [refreshSuperAdminData]);

  useEffect(() => {
    let disposed = false;
    let unsubAuth: (() => void) | undefined;
    let deferTimer: number | undefined;

    const fallbackTimer = hasInitialSessionHint
      ? window.setTimeout(() => {
          if (!disposed) setAuthReady(true);
        }, 4500)
      : undefined;

    const bootFirebase = async () => {
      try {
        const { authMod, fbMod, portalMod } = await loadFirebaseRuntime();
        if (disposed) return;

        // Refresh landing configuration in background without blocking initial paint
        void portalMod
          .getPlatformLandingConfig()
          .then((cfg) => {
            if (disposed) return;
            setLandingConfig(cfg);
            try {
              window.localStorage.setItem(LANDING_CACHE_KEY, JSON.stringify(cfg));
            } catch {
              // Ignore storage quota errors (e.g. very large base64 logo)
            }
          })
          .catch(() => {
            // Fallback silently to defaults if config doc is not yet initialized
          });

        unsubAuth = authMod.onAuthStateChanged(fbMod.auth, async (user) => {
          if (disposed) return;
          setCurrentUser(user);
          if (user) {
            setAuthError(null);
            const sa = portalMod.isSuperAdminUser(user);
            setIsSuperAdmin(sa);
            void import(sa ? './components/SuperAdminConsole' : './components/PortalWorkspace');
            if (sa) {
              if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
              setAuthReady(true);
            }
            try {
              await syncSignedInUser(user, portalMod);
            } catch (err) {
              if (!disposed) {
                const rawMsg = err instanceof Error ? err.message : '';
                const isPermissionOrMissing =
                  rawMsg.includes('Missing or insufficient permissions') ||
                  rawMsg.includes('Failed to get document') ||
                  rawMsg.includes('INSTITUTE_NOT_FOUND');
                if (isPermissionOrMissing && user.isAnonymous) {
                  writeSessionHint(false);
                  preserveNextAuthErrorRef.current = true;
                  setAuthError(
                    tx(
                      'Your previous portal session expired or was revoked. Please sign in again.',
                      'আপনার আগের লগইন সেশনের মেয়াদ শেষ হয়েছে বা অনুমোদন বাতিল হয়েছে। অনুগ্রহ করে আবার লগইন করুন।'
                    )
                  );
                  await authMod.signOut(fbMod.auth).catch(() => undefined);
                } else if (isPermissionOrMissing) {
                  setAuthError(
                    tx(
                      'Unable to verify portal access for this account. Please retry or sign in with your institute credentials.',
                      'এই অ্যাকাউন্টের পোর্টাল অনুমোদন যাচাই করা যায়নি। পুনরায় চেষ্টা করুন অথবা প্রতিষ্ঠানের ইউজারনেম ও পাসওয়ার্ড দিয়ে লগইন করুন।'
                    )
                  );
                } else {
                  setAuthError(rawMsg || 'Failed to load portal session.');
                }
              }
            } finally {
              if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
              if (!disposed) setAuthReady(true);
            }
          } else {
            if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
            if (preserveNextAuthErrorRef.current) {
              preserveNextAuthErrorRef.current = false;
            } else {
              setAuthError(null);
            }
            writeSessionHint(false);
            clearAllPortalSessionState();
            setIsSuperAdmin(false);
            setInstitutes([]);
            setActiveInstitute(null);
            setActiveMember(null);
            setIsSupportMode(false);
            if (!parsePublicRouteFromLocation()) {
              stripScreenQueryFromUrl();
            }
            setAuthReady(true);
          }
        });
      } catch {
        if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
        if (!disposed) setAuthReady(true);
      }
    };

    if (hasInitialSessionHint) {
      // Returning user: restore session immediately
      void bootFirebase();
    } else {
      // First-time visitor: let LoginScreen/PublicLink paint first frame before warming up Firebase SDKs
      deferTimer = window.setTimeout(() => {
        if (!disposed) void bootFirebase();
      }, 80);
    }

    return () => {
      disposed = true;
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      if (deferTimer !== undefined) window.clearTimeout(deferTimer);
      if (unsubAuth) unsubAuth();
    };
  }, [hasInitialSessionHint, syncSignedInUser]);

  const handleRetrySession = async () => {
    setBusy(true);
    setAuthError(null);
    try {
      const { authMod, fbMod, portalMod } = await loadFirebaseRuntime();
      if (fbMod.auth.currentUser) {
        try {
          await syncSignedInUser(fbMod.auth.currentUser, portalMod);
        } catch (err) {
          const rawMsg = err instanceof Error ? err.message : '';
          if (
            (rawMsg.includes('Missing or insufficient permissions') ||
              rawMsg.includes('INSTITUTE_NOT_FOUND')) &&
            fbMod.auth.currentUser.isAnonymous
          ) {
            writeSessionHint(false);
            preserveNextAuthErrorRef.current = true;
            setAuthError(
              tx(
                'Your previous portal session expired or was revoked. Please sign in again.',
                'আপনার আগের লগইন সেশনের মেয়াদ শেষ হয়েছে বা অনুমোদন বাতিল হয়েছে। অনুগ্রহ করে আবার লগইন করুন।'
              )
            );
            await authMod.signOut(fbMod.auth).catch(() => undefined);
            return;
          }
          throw err;
        }
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      setAuthError(
        rawMsg.includes('Missing or insufficient permissions')
          ? tx(
              'Unable to verify portal access. Please sign in again with your institute credentials.',
              'পোর্টাল অনুমোদন যাচাই করা যায়নি। অনুগ্রহ করে আবার প্রতিষ্ঠানের ইউজারনেম ও পাসওয়ার্ড দিয়ে লগইন করুন।'
            )
          : rawMsg || 'Failed to load portal session.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setBusy(true);
    setAuthError(null);
    try {
      const { authMod, fbMod, portalMod } = await loadFirebaseRuntime();
      const cred = await authMod.signInWithPopup(fbMod.auth, fbMod.googleAuthProvider);
      if (portalMod.isSuperAdminUser(cred.user)) {
        setCurrentUser(cred.user);
        setIsSuperAdmin(true);
        return;
      }
      await syncSignedInUser(cred.user, portalMod);
      const profile = await portalMod.ensureUserProfile(cred.user);
      if (!profile.activeInstituteId) {
        setForceInstituteModeKey((k) => k + 1);
        setAuthError(
          tx(
            'Your Google account is verified, but not yet linked to an institute. Enter the Institute Username and Password issued by the Super Admin below.',
            'আপনার গুগল অ্যাকাউন্ট যাচাই হয়েছে, তবে এখনো কোনো প্রতিষ্ঠানের সাথে যুক্ত নয়। নিচে সুপার অ্যাডমিনের দেওয়া ইউজারনেম ও পাসওয়ার্ড দিয়ে লগইন করুন।'
          )
        );
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : tx('Google sign-in failed.', 'গুগল সাইন-ইন ব্যর্থ হয়েছে।')
      );
    } finally {
      setBusy(false);
    }
  };

  const handleInstituteCredentialLogin = async (username: string, password: string) => {
    setBusy(true);
    setAuthError(null);
    // Pre-fetch PortalWorkspace chunk in parallel with auth verification
    void import('./components/PortalWorkspace');
    let createdAnonSession = false;
    let runtime: FirebaseRuntime | null = null;
    try {
      runtime = await loadFirebaseRuntime();
      const { authMod, fbMod, portalMod } = runtime;
      let user = fbMod.auth.currentUser;
      if (!user) {
        const cred = await authMod.signInAnonymously(fbMod.auth);
        user = cred.user;
        createdAnonSession = true;
      }
      await portalMod.ensureUserProfile(user);
      const { institute, member } = await portalMod.claimInstituteWithCredentials(
        user,
        username,
        password
      );
      writeSessionHint(true);
      setActiveInstitute(institute);
      setActiveMember(member);
      setIsSupportMode(false);
    } catch (err) {
      if (createdAnonSession && runtime?.fbMod.auth.currentUser?.isAnonymous) {
        await runtime.authMod.signOut(runtime.fbMod.auth).catch(() => undefined);
      }
      const msg =
        err instanceof Error
          ? err.message
          : tx('Unable to verify institute credentials.', 'প্রতিষ্ঠানের তথ্য যাচাই করা যায়নি।');
      if (msg === 'INVALID_CREDENTIALS') {
        setAuthError(
          tx(
            'Invalid Institute Username or Password. Please verify with your Super Admin.',
            'ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।'
          )
        );
      } else if (msg === 'CREDENTIAL_INACTIVE') {
        setAuthError(
          tx(
            'These credentials have been deactivated. Please request updated credentials.',
            'এই লগইন তথ্য নিষ্ক্রিয় করা হয়েছে। নতুন পাসওয়ার্ডের জন্য যোগাযোগ করুন।'
          )
        );
      } else if (msg.includes('Missing or insufficient permissions')) {
        setAuthError(
          tx(
            'This institute workspace is currently suspended or access is restricted. Contact your administrator.',
            'এই প্রতিষ্ঠানের পোর্টালটি সাময়িকভাবে স্থগিত বা সীমাবদ্ধ রয়েছে। প্রশাসকের সাথে যোগাযোগ করুন।'
          )
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      const { authMod, fbMod } = await loadFirebaseRuntime();
      await authMod.signOut(fbMod.auth);
      writeSessionHint(false);
      clearAllPortalSessionState();
      setActiveInstitute(null);
      setActiveMember(null);
      setIsSupportMode(false);
      if (typeof window !== 'undefined') {
        window.history.replaceState({ gateway: true }, '', '/');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenInstitutePortal = async (institute: Institute) => {
    saveSupportInstituteId(institute.id);
    if (typeof window !== 'undefined') {
      window.history.replaceState({ saConsole: true }, '', '/');
      window.history.pushState(
        { supportMode: true, instituteId: institute.id, portalScreen: 'home' },
        '',
        '/'
      );
    }
    setActiveInstitute(institute);
    setActiveMember(null);
    setIsSupportMode(true);
  };

  const handleExitSupportMode = () => {
    saveSupportInstituteId(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState({ saConsole: true }, '', '/');
    }
    setActiveInstitute(null);
    setIsSupportMode(false);
    void refreshSuperAdminData();
  };

  const handleExitPublicLink = () => {
    if (typeof window !== 'undefined') {
      window.history.pushState({ gateway: true }, '', '/');
    }
    setPublicRoute(null);
    setAuthError(null);
  };

  const handleExitVerify = () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      const keys = ['verify', 'eiin', 'sl', 'id', 'r', 't', 'gpa', 'g', 'st', 'vc', 'inst', 'n', 'c', 'ex'];
      for (const k of keys) url.searchParams.delete(k);
      const qs = url.searchParams.toString();
      window.history.replaceState(
        window.history.state,
        '',
        `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`
      );
    }
    setVerifyParams(null);
    setAuthError(null);
  };

  const workspaceFallback = (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3">
      <div className="w-8 h-8 rounded-full border-2 border-[#bfdbfe] border-t-[#2563eb] animate-spin" />
      <div className="text-xs font-semibold text-slate-600">
        {tx('Opening Institute Portal...', 'ইনস্টিটিউট পোর্টাল চালু হচ্ছে...')}
      </div>
    </div>
  );

  if (verifyParams) {
    return (
      <div key={`verify-${verifyParams.pt || verifyParams.vc || verifyParams.sl}`} className="ip-anim-fade">
        <Suspense fallback={workspaceFallback}>
          <ResultVerifyPage data={verifyParams} onBackToPortal={handleExitVerify} />
        </Suspense>
      </div>
    );
  }

  if (publicRoute) {
    return (
      <div key={`public-${publicRoute.mode}-${publicRoute.slug}`} className="ip-anim-fade">
        <Suspense fallback={workspaceFallback}>
          <PublicLinkPortal
            mode={publicRoute.mode}
            slug={publicRoute.slug}
            onExitToLogin={handleExitPublicLink}
          />
        </Suspense>
      </div>
    );
  }

  if (!authReady) {
    return workspaceFallback;
  }

  if (currentUser && activeInstitute) {
    return (
      <div key={`portal-${activeInstitute.id}`} className="ip-anim-fade">
        <Suspense fallback={workspaceFallback}>
          <PortalWorkspace
            institute={activeInstitute}
            currentUid={currentUser.uid}
            currentEmail={currentUser.email || activeMember?.username || activeInstitute.portalUsername}
            currentDisplayName={
              isSupportMode
                ? tx('Super Admin', 'সুপার অ্যাডমিন')
                : activeMember?.displayName || activeInstitute.principalName || activeInstitute.name
            }
            currentRole={isSupportMode ? 'superadmin' : activeMember?.role || 'staff'}
            isSupportMode={isSupportMode}
            onExitSupportMode={handleExitSupportMode}
            onSignOut={handleSignOut}
            onInstitutePatched={(patch) =>
              setActiveInstitute((prev) => (prev ? { ...prev, ...patch } : prev))
            }
          />
        </Suspense>
      </div>
    );
  }

  if (currentUser && isSuperAdmin) {
    return (
      <div key="superadmin" className="ip-anim-fade">
        <Suspense fallback={workspaceFallback}>
          <SuperAdminConsole
            superAdminUid={currentUser.uid}
            superAdminEmail={currentUser.email || ''}
            institutes={institutes}
            loading={loadingInstitutes}
            landingConfig={landingConfig}
            onLandingConfigUpdated={(next) => {
              setLandingConfig(next);
              try {
                window.localStorage.setItem(LANDING_CACHE_KEY, JSON.stringify(next));
              } catch {
                // Ignore storage quota errors
              }
            }}
            onRefresh={refreshSuperAdminData}
            onOpenInstitutePortal={handleOpenInstitutePortal}
            onSignOut={handleSignOut}
          />
        </Suspense>
      </div>
    );
  }

  return (
    <div key="login" className="ip-anim-fade">
      <LoginScreen
        loading={busy}
        error={authError}
        signedInEmail={currentUser?.email || null}
        landingConfig={landingConfig}
        forceInstituteModeKey={forceInstituteModeKey}
        onRetrySession={currentUser ? handleRetrySession : undefined}
        onInstituteCredentialLogin={handleInstituteCredentialLogin}
        onGoogleLogin={handleGoogleLogin}
        onSignOut={handleSignOut}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <LanguageProvider>
          <PortalApp />
        </LanguageProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
