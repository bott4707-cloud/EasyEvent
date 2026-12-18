import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import type { Account, AppData, Event, EventStatus, RequestStatus, Role, ShiftStatus } from "../types";
import { api, ApiError, type EventInput, type SignupInput } from "../api/client";

interface AuthContextValue {
  currentUser: Account | null;
  appData: AppData;
  publicEvents: Event[];
  loading: boolean;
  isBackendConnected: boolean;
  login: (email: string, password: string) => Promise<Account>;
  signup: (input: SignupInput) => Promise<Account>;
  logout: () => Promise<void>;
  refreshState: () => Promise<void>;
  updateProfile: (input: {
    name?: string;
    email?: string;
    avatarUrl?: string | null;
    phone?: string;
    preferredLanguage?: string;
  }) => Promise<Account>;
  updateShift: (shiftId: string, status: ShiftStatus) => Promise<void>;
  workerCheckIn: (shiftId: string, checkinCode?: string) => Promise<void>;
  workerCheckOut: (shiftId: string) => Promise<void>;
  updateAvailability: (change: { available?: boolean; availableDates?: string[] }) => Promise<void>;
  applyForShift: (eventId: string, duty?: string) => Promise<void>;
  cancelWorkerShift: (shiftId: string) => Promise<boolean>;
  verifyAttendance: (shiftId: string, attended: boolean) => Promise<void>;
  rateCompletedShift: (shiftId: string, rating: number, feedback?: string) => Promise<void>;
  createEvent: (input: EventInput) => Promise<boolean>;
  updateOrganizerEvent: (id: string, changes: Partial<Event>) => Promise<void>;
  createRequest: (input: {
    eventId: string;
    quantity: number;
    duty: string;
    ratePerWorkerInr?: number;
  }) => Promise<boolean>;
  cancelRequest: (requestId: string) => Promise<void>;
  updateAdminEvent: (id: string, changes: Partial<Event> & { status?: EventStatus }) => Promise<void>;
  deleteAdminEvent: (id: string) => Promise<void>;
  updateAdminRequest: (id: string, status: RequestStatus) => Promise<void>;
  deleteAdminRequest: (id: string) => Promise<void>;
  updateAdminUser: (
    id: string,
    changes: {
      role?: Role;
      verified?: boolean;
      suspendedUntil?: string | null;
      warningReason?: string | null;
      warnings?: number;
    }
  ) => Promise<void>;
  deleteAdminUser: (id: string) => Promise<void>;
  uploadImage: (
    image: string,
    filename?: string,
    folder?: "events" | "avatars"
  ) => Promise<{ url: string; storage: string; size: number }>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const EMPTY_APP_DATA: AppData = {
  users: [],
  events: [],
  requests: [],
  shifts: [],
  available: false,
  availableDates: [],
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [isBackendConnected, setIsBackendConnected] = useState(false);

  const [publicEvents, setPublicEvents] = useState<Event[]>([]);
  const [appData, setAppData] = useState<AppData>(EMPTY_APP_DATA);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [events, session] = await Promise.all([
          api.loadEvents().catch(() => null),
          api.loadSession().catch((err) => {
            if (err instanceof ApiError && err.status === 401) return null;
            return null;
          }),
        ]);

        if (!active) return;

        if (events && Array.isArray(events)) {
          setPublicEvents(events);
          setIsBackendConnected(true);
        }

        if (session && session.user) {
          setCurrentUser(session.user);
          setAppData(session.data);
          setIsBackendConnected(true);
        }
      } catch (err) {
        console.warn("Initialization handshake error:", err);
      } finally {
        if (active) setLoading(false);
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const [session, events] = await Promise.all([api.reloadState(), api.loadEvents()]);
      setCurrentUser(session.user);
      setAppData(session.data);
      setPublicEvents(events);
      setIsBackendConnected(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setCurrentUser(null);
        setAppData(EMPTY_APP_DATA);
      } else {
        console.warn("Backend state refresh error", err);
      }
    }
  }, []);

  // Dynamic live synchronization across tabs & backend mutations (events + authenticated state)
  useEffect(() => {
    const syncLive = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (currentUser) {
        void refreshState();
      } else {
        api
          .loadEvents()
          .then((events) => {
            if (Array.isArray(events)) {
              setPublicEvents(events);
              setIsBackendConnected(true);
            }
          })
          .catch(() => {});
      }
    };

    const intervalId = window.setInterval(syncLive, 30000);
    const handleVisibility = () => {
      if (!document.hidden) syncLive();
    };
    let progressTimer: number | null = null;
    const handleRealtimeProgress = () => {
      if (progressTimer) window.clearTimeout(progressTimer);
      progressTimer = window.setTimeout(() => {
        syncLive();
      }, 450);
    };

    window.addEventListener("focus", syncLive);
    window.addEventListener("sangam:realtime-progress", handleRealtimeProgress);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      if (progressTimer) window.clearTimeout(progressTimer);
      window.removeEventListener("focus", syncLive);
      window.removeEventListener("sangam:realtime-progress", handleRealtimeProgress);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [currentUser, refreshState]);

  const login = useCallback(async (email: string, password: string): Promise<Account> => {
    const normalizedEmail = email.trim().toLowerCase();
    const session = await api.login(normalizedEmail, password);
    setCurrentUser(session.user);
    setAppData(session.data);
    setIsBackendConnected(true);
    try {
      localStorage.setItem("easyevent_has_account", "true");
    } catch {
      // ignore storage failure
    }
    if (session.data?.events) {
      setPublicEvents(session.data.events);
    }
    return session.user;
  }, []);

  const signup = useCallback(async (input: SignupInput): Promise<Account> => {
    const session = await api.signup(input);
    setCurrentUser(session.user);
    setAppData(session.data);
    setIsBackendConnected(true);
    try {
      localStorage.setItem("easyevent_has_account", "true");
    } catch {
      // ignore storage failure
    }
    if (session.data?.events) {
      setPublicEvents(session.data.events);
    }
    return session.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch (err) {
      console.warn("Logout error", err);
    }
    setCurrentUser(null);
    setAppData(EMPTY_APP_DATA);
  }, []);

  const updateProfile = useCallback(
    async (input: {
      name?: string;
      email?: string;
      avatarUrl?: string | null;
      phone?: string;
      preferredLanguage?: string;
    }) => {
      const res = await api.updateProfile(input);
      setCurrentUser(res.user);
      setAppData((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === res.user.id ? { ...u, ...res.user } : u)),
      }));
      return res.user;
    },
    []
  );

  const updateShift = useCallback(
    async (shiftId: string, status: ShiftStatus) => {
      await api.updateShift(shiftId, status);
      await refreshState();
    },
    [refreshState]
  );

  const workerCheckIn = useCallback(
    async (shiftId: string, checkinCode?: string) => {
      await api.workerCheckIn(shiftId, checkinCode);
      await refreshState();
    },
    [refreshState]
  );

  const workerCheckOut = useCallback(
    async (shiftId: string) => {
      await api.workerCheckOut(shiftId);
      await refreshState();
    },
    [refreshState]
  );

  const updateAvailability = useCallback(
    async (change: { available?: boolean; availableDates?: string[] }) => {
      setAppData((prev) => {
        const nextAvail = change.available !== undefined ? change.available : prev.available;
        const nextDates = change.availableDates !== undefined ? change.availableDates : prev.availableDates;
        return {
          ...prev,
          available: nextAvail,
          availableDates: nextDates,
          users: prev.users.map((u) =>
            u.id === currentUser?.id || u.email.toLowerCase() === currentUser?.email.toLowerCase()
              ? { ...u, available: nextAvail, availableDates: nextDates }
              : u
          ),
        };
      });

      await api.updateAvailability(change);
    },
    [currentUser]
  );

  const applyForShift = useCallback(
    async (eventId: string, duty?: string) => {
      await api.applyForShift(eventId, duty);
      await refreshState();
    },
    [refreshState]
  );

  const cancelWorkerShift = useCallback(
    async (shiftId: string): Promise<boolean> => {
      await api.cancelWorkerShift(shiftId);
      await refreshState();
      return true;
    },
    [refreshState]
  );

  const verifyAttendance = useCallback(
    async (shiftId: string, attended: boolean): Promise<void> => {
      await api.verifyAttendance(shiftId, attended);
      await refreshState();
    },
    [refreshState]
  );

  const rateCompletedShift = useCallback(
    async (shiftId: string, rating: number, feedback?: string): Promise<void> => {
      await api.rateCompletedShift(shiftId, rating, feedback);
      await refreshState();
    },
    [refreshState]
  );

  const createEvent = useCallback(
    async (input: EventInput): Promise<boolean> => {
      await api.createEvent(input);
      await refreshState();
      return true;
    },
    [refreshState]
  );

  const updateOrganizerEvent = useCallback(
    async (id: string, changes: Partial<Event>) => {
      await api.updateOrganizerEvent(id, changes);
      await refreshState();
    },
    [refreshState]
  );

  const createRequest = useCallback(
    async (input: {
      eventId: string;
      quantity: number;
      duty: string;
      ratePerWorkerInr?: number;
    }): Promise<boolean> => {
      await api.createRequest(input);
      await refreshState();
      return true;
    },
    [refreshState]
  );

  const cancelRequest = useCallback(
    async (requestId: string) => {
      await api.cancelRequest(requestId);
      await refreshState();
    },
    [refreshState]
  );

  const updateAdminEvent = useCallback(
    async (id: string, changes: Partial<Event> & { status?: EventStatus }) => {
      await api.updateEvent(id, changes);
      await refreshState();
    },
    [refreshState]
  );

  const deleteAdminEvent = useCallback(
    async (id: string) => {
      await api.deleteEvent(id);
      await refreshState();
    },
    [refreshState]
  );

  const updateAdminRequest = useCallback(
    async (id: string, status: RequestStatus) => {
      await api.updateRequest(id, status);
      await refreshState();
    },
    [refreshState]
  );

  const deleteAdminRequest = useCallback(
    async (id: string) => {
      await api.deleteRequest(id);
      await refreshState();
    },
    [refreshState]
  );

  const updateAdminUser = useCallback(
    async (
      id: string,
      changes: {
        role?: Role;
        verified?: boolean;
        suspendedUntil?: string | null;
        warningReason?: string | null;
        warnings?: number;
      }
    ) => {
      await api.updateAdminUser(id, changes);
      await refreshState();
    },
    [refreshState]
  );

  const deleteAdminUser = useCallback(
    async (id: string) => {
      await api.deleteUser(id);
      await refreshState();
    },
    [refreshState]
  );

  const uploadImage = useCallback(
    async (image: string, filename?: string, folder: "events" | "avatars" = "events") => {
      return await api.uploadImage(image, filename, folder);
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        appData,
        publicEvents,
        loading,
        isBackendConnected,
        login,
        signup,
        logout,
        refreshState,
        updateProfile,
        updateShift,
        workerCheckIn,
        workerCheckOut,
        updateAvailability,
        applyForShift,
        cancelWorkerShift,
        verifyAttendance,
        rateCompletedShift,
        createEvent,
        updateOrganizerEvent,
        createRequest,
        cancelRequest,
        updateAdminEvent,
        deleteAdminEvent,
        updateAdminRequest,
        deleteAdminRequest,
        updateAdminUser,
        deleteAdminUser,
        uploadImage,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
