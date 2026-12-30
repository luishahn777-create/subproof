// Pure auth-state machine and protected-route resolver.
// No DOM imports so transitions can be unit-tested in Node.

export const AUTH_STATUS = Object.freeze({
  INITIALIZING: 'initializing',
  UNAUTHENTICATED: 'unauthenticated',
  AUTHENTICATED: 'authenticated',
  DEMO: 'demo'
});

export function createInitialAuthState() {
  return {
    status: AUTH_STATUS.INITIALIZING,
    user: null,
    mode: 'firebase', // 'firebase' | 'demo'
    error: null,
    needsEmailVerification: false,
    demoReason: null
  };
}

export function reduceAuthState(state, event) {
  switch (event?.type) {
    case 'AUTH_USER': {
      const user = event.user;
      if (!user || !user.uid) {
        return {
          ...state,
          status: AUTH_STATUS.UNAUTHENTICATED,
          user: null,
          mode: 'firebase',
          needsEmailVerification: false
        };
      }
      return {
        ...state,
        status: AUTH_STATUS.AUTHENTICATED,
        user: {
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || '',
          emailVerified: Boolean(user.emailVerified)
        },
        mode: 'firebase',
        error: null,
        demoReason: null,
        needsEmailVerification: !user.emailVerified
      };
    }
    case 'SIGN_OUT':
      return {
        status: AUTH_STATUS.UNAUTHENTICATED,
        user: null,
        mode: 'firebase',
        error: null,
        needsEmailVerification: false,
        demoReason: null
      };
    case 'ENTER_DEMO':
      return {
        status: AUTH_STATUS.DEMO,
        user: {
          uid: 'demo_local_owner',
          email: 'demo@local.invalid',
          displayName: 'Local Demo Owner',
          emailVerified: true
        },
        mode: 'demo',
        error: null,
        needsEmailVerification: false,
        demoReason: event.reason || 'Firebase unavailable'
      };
    case 'AUTH_ERROR':
      return {
        ...state,
        error: event.error || 'Authentication failed.'
      };
    case 'CLEAR_ERROR':
      return {
        ...state,
        error: null
      };
    default:
      return state;
  }
}

export function isDashboardAllowed(state) {
  return Boolean(state && (state.status === AUTH_STATUS.AUTHENTICATED || state.status === AUTH_STATUS.DEMO) && state.user);
}

export function resolveProtectedRoute(state, requestedHash = '') {
  const hash = String(requestedHash || '').trim();
  if (state.status === AUTH_STATUS.INITIALIZING) {
    return { view: 'loading', hash: hash || '#/login', redirect: false };
  }
  if (!isDashboardAllowed(state)) {
    const authHash = hash === '#/signup' || hash === '#/reset' ? hash : '#/login';
    return {
      view: 'auth',
      hash: authHash,
      redirect: hash !== authHash
    };
  }
  return {
    view: 'dashboard',
    hash: '#/dashboard',
    redirect: hash !== '#/dashboard'
  };
}
