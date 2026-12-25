// App-wide state: the student profile (interests, documents, completed courses,
// skills, preferences) and the semester plan.
//
import {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {api, demoState, savedProfileKey} from '../api/client';
import {storage} from '../lib/storage';
import {sumOf} from '../lib/format';

const SAVE_DELAY_MS = 600;

// Demo and normal runs keep separate saved state, so demo data never leaks into real use.
const STORAGE_PREFIX = demoState ? 'cc.demo' : 'cc';
const PROFILE_KEY = `${STORAGE_PREFIX}.profile.v2`;
const PLAN_KEY = `${STORAGE_PREFIX}.plan.v2`;
// Demo only: who is "logged in" (the demo has no backend to keep a session).
const DEMO_USER_KEY = `${STORAGE_PREFIX}.user`;

// An empty profile. Names and degree come from the student; nothing is invented.
const EMPTY_PROFILE = {
    firstName: '',
    lastName: '',
    email: '',
    githubUser: '',
    degreeProgram: 'M.Sc. Informatics',
    faculty: '',
    currentSemester: 1,
    targetGraduation: '',
    degreeEcts: 120,
    specialization: '',
    preferredLanguage: 'English & German',
    timeCommitment: 'Full-time Study (0h external work)',
    // Recommendation inputs
    interestText: '',
    targetEcts: 30,
    languagePref: 'any',
    files: [],
    completedCourses: [],
    skills: [],
    commitments: [],
    priorities: {},
};

const INITIAL_PROFILE = {...EMPTY_PROFILE, ...demoState?.profile};
const INITIAL_PLAN = demoState?.plan ?? [];

function loadProfile() {
    const saved = storage.get(PROFILE_KEY, {});
    // Files still "processing" when the page closed never finished; drop them.
    const files = (saved.files || []).filter((file) => file.status === 'processed');
    return {...INITIAL_PROFILE, ...saved, files};
}

function savedInBrowser() {
    const saved = storage.get(PROFILE_KEY, null);
    if (!saved) return null;
    return {profile: loadProfile(), plan: storage.get(PLAN_KEY, [])};
}

// True once the student told us enough to recommend courses.
export function hasRecommendationInputs(profile) {
    return profile.interestText.trim().length > 0 || profile.completedCourses.length > 0;
}

// --- Merging an uploaded document into the profile ---------------------------

function toCompletedCourse(module, sourceId) {
    return {
        id: module.module_id,
        name: module.name,
        ects: module.ects,
        grade: module.grade == null ? '' : Number(module.grade).toFixed(1),
        semester: module.semester,
        type: module.course_type,
        exam_style: module.exam_style,
        source: sourceId,
    };
}

function describeDocument(result) {
    if (result.kind === 'cv') return `CV: ${result.skills.length} skills found`;
    const graded = result.modules.filter((m) => m.grade != null).length;
    return `Read ${result.modules.length} modules, ${sumOf(result.modules, 'ects')} ECTS, ${graded} with grades`;
}

// Adds what the parser read, skipping courses and skills the profile already has.
function mergeDocumentResult(profile, fileId, result) {
    const knownCourseIds = new Set(profile.completedCourses.map((c) => c.id));
    const knownSkills = new Set(profile.skills.map((s) => s.name.toLowerCase()));
    const newCourses = result.modules
        .filter((m) => !knownCourseIds.has(m.module_id))
        .map((m) => toCompletedCourse(m, fileId));
    const newSkills = result.skills
        .filter((name) => !knownSkills.has(name.toLowerCase()))
        .map((name) => ({name, source: fileId}));
    return {
        ...profile,
        completedCourses: [...profile.completedCourses, ...newCourses],
        skills: [...profile.skills, ...newSkills],
        files: updateFile(profile.files, fileId, {
            status: 'processed',
            kind: result.kind,
            description: describeDocument(result)
        }),
    };
}

function updateFile(files, fileId, patch) {
    return files.map((file) => (file.id === fileId ? {...file, ...patch} : file));
}

function useAutosave(value, key, save, enabled) {
    const lastSavedKey = useRef(null);
    const pending = useRef(null);
    const queue = useRef(Promise.resolve());
    const [error, setError] = useState(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!enabled || key === lastSavedKey.current) return;
        pending.current = value;
        const timer = setTimeout(() => {
            pending.current = null;
            queue.current = queue.current
                .then(() => save(value))
                .then(() => {
                    lastSavedKey.current = key;
                    setError(null);
                })
                .catch(setError);
        }, SAVE_DELAY_MS);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, enabled, attempt]);

    useEffect(() => {
        const flush = () => {
            if (pending.current) save(pending.current, {keepalive: true}).catch(() => {
            });
        };
        window.addEventListener('pagehide', flush);
        return () => window.removeEventListener('pagehide', flush);
    }, [save]);

    const markSaved = useCallback((savedKey) => {
        lastSavedKey.current = savedKey;
    }, []);
    const retry = useCallback(() => setAttempt((n) => n + 1), []);
    return {error, retry, markSaved};
}

// --- Provider ----------------------------------------------------------------

const AppStateContext = createContext(null);

export function AppStateProvider({children}) {
    const [profile, setProfile] = useState(() => (demoState ? loadProfile() : INITIAL_PROFILE));
    const [plan, setPlan] = useState(() => (demoState ? storage.get(PLAN_KEY, INITIAL_PLAN) : []));
    const [username, setUsername] = useState(() => (demoState ? storage.get(DEMO_USER_KEY, null) : null));
    // status: loading | ready | signedOut | error
    const [load, setLoad] = useState(() => {
        if (!demoState) return {status: 'loading'};
        return {status: storage.get(DEMO_USER_KEY, null) ? 'ready' : 'signedOut'};
    });
    const [loadAttempt, setLoadAttempt] = useState(0);
    const useBackend = !demoState && load.status === 'ready';

    const profileSave = useAutosave(profile, savedProfileKey(profile), api.saveProfile, useBackend);
    const planSave = useAutosave(plan, JSON.stringify(plan), api.savePlan, useBackend);

    // if demo
    useEffect(() => {
        if (demoState) storage.set(PROFILE_KEY, profile);
    }, [profile]);
    useEffect(() => {
        if (demoState) storage.set(PLAN_KEY, plan);
    }, [plan]);

    // if not demo
    useEffect(() => {
        if (demoState) return;
        let cancelled = false;
        setLoad({status: 'loading'});
        api.getUserData()
            .then((me) => {
                if (cancelled) return;
                // Never saved in the backend: take over what this browser saved
                // earlier. It isn't marked as saved, so it gets saved now.
                const fromBrowser = me.saved ? null : savedInBrowser();
                if (fromBrowser) {
                    setProfile(fromBrowser.profile);
                    setPlan(fromBrowser.plan);
                } else {
                    const loaded = {...EMPTY_PROFILE, ...me.profile};
                    profileSave.markSaved(savedProfileKey(loaded));
                    planSave.markSaved(JSON.stringify(me.plan));
                    setProfile(loaded);
                    setPlan(me.plan);
                }
                setUsername(me.username);
                setLoad({status: 'ready'});
            })
            .catch((error) => {
                if (cancelled) return;
                // 401: no valid session, so show the login page
                setLoad(error.status === 401 ? {status: 'signedOut'} : {status: 'error', error});
            });
        return () => {
            cancelled = true;
        };
    }, [loadAttempt]);

    const reload = () => setLoadAttempt((n) => n + 1);
    const saveError = profileSave.error || planSave.error;

    // The session ran out while working: back to the login page. Logging in again
    // reloads what the server has, so edits from the last moment may need redoing.
    useEffect(() => {
        if (saveError?.status === 401) setLoad({status: 'signedOut'});
    }, [saveError]);
    const retrySave = () => {
        profileSave.retry();
        planSave.retry();
    };

    // Logs in, or creates the account first when `signUp` is set. Errors reach the caller.
    const logIn = async (credentials, {signUp = false} = {}) => {
        const user = await (signUp ? api.signUp(credentials) : api.logIn(credentials));
        setUsername(user.username);
        if (demoState) {
            storage.set(DEMO_USER_KEY, user.username);
            setLoad({status: 'ready'});
        } else {
            reload(); // loads this user's profile and plan
        }
    };

    const logOut = async () => {
        try {
            await api.logOut();
        } catch {
            // Still sign out here; an expired session on the server is harmless.
        }
        if (demoState) {
            storage.set(DEMO_USER_KEY, null);
        } else {
            // Don't leave the previous user's data in memory.
            setProfile(EMPTY_PROFILE);
            setPlan([]);
        }
        setUsername(null);
        setLoad({status: 'signedOut'});
    };

    const updateProfile = (patch) => setProfile((p) => ({...p, ...patch}));

    // Uploads a transcript or CV and merges what the parser read into the profile.
    const addDocument = async (file) => {
        const fileId = `${file.name}-${file.size}-${Date.now()}`;
        const pendingFile = {id: fileId, name: file.name, size: file.size, status: 'processing'};
        setProfile((p) => ({...p, files: [...p.files, pendingFile]}));
        try {
            const result = await api.uploadDocument(file);
            setProfile((p) => mergeDocumentResult(p, fileId, result));
        } catch (err) {
            setProfile((p) => ({
                ...p,
                files: updateFile(p.files, fileId, {status: 'error', description: err.message})
            }));
        }
    };

    // Removing a document also removes what was imported from it.
    const removeDocument = (fileId) => setProfile((p) => ({
        ...p,
        files: p.files.filter((f) => f.id !== fileId),
        completedCourses: p.completedCourses.filter((c) => c.source !== fileId),
        skills: p.skills.filter((s) => s.source !== fileId),
    }));

    const addCommitment = (commitment) => setProfile((p) => ({
        ...p,
        commitments: [...p.commitments, {...commitment, id: `c-${Date.now()}`}],
    }));

    const removeCommitment = (commitmentId) => setProfile((p) => ({
        ...p,
        commitments: p.commitments.filter((c) => c.id !== commitmentId),
    }));

    const togglePlan = (courseId) => setPlan((ids) => (
        ids.includes(courseId) ? ids.filter((id) => id !== courseId) : [...ids, courseId]
    ));

    const addToPlan = (courseIds) => setPlan((ids) => [...new Set([...ids, ...courseIds])]);

    // Demo only: start over with the prepared profile.
    const resetDemo = () => {
        setProfile(INITIAL_PROFILE);
        setPlan(INITIAL_PLAN);
    };

    const state = {
        username,
        logIn,
        logOut,
        load,
        reload,
        saveError,
        retrySave,
        profile,
        updateProfile,
        addDocument,
        removeDocument,
        addCommitment,
        removeCommitment,
        plan,
        togglePlan,
        addToPlan,
        resetDemo,
    };
    return <AppStateContext.Provider value={state}>{children}</AppStateContext.Provider>;
}

export function useAppState() {
    const state = useContext(AppStateContext);
    if (!state) throw new Error('useAppState must be used inside AppStateProvider');
    return state;
}
