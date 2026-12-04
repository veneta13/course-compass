// App-wide state: the student profile (interests, documents, completed courses,
// skills, preferences) and the semester plan. Persisted in localStorage until the
// backend stores profiles.
import {createContext, useContext, useEffect, useState} from 'react';
import {api, demoState} from '../api/client';
import {storage} from '../lib/storage';
import {sumOf} from '../lib/format';

// Demo and normal runs keep separate saved state, so demo data never leaks into real use.
const STORAGE_PREFIX = demoState ? 'cc.demo' : 'cc';
const PROFILE_KEY = `${STORAGE_PREFIX}.profile.v2`;
const PLAN_KEY = `${STORAGE_PREFIX}.plan.v2`;

// An empty profile. Names and degree come from the student; nothing is invented.
const EMPTY_PROFILE = {
    firstName: '',
    lastName: '',
    email: '',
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
    maxHoursPerWeek: null,
    languagePref: 'any',
    files: [],
    completedCourses: [],
    skills: [],
    commitments: [],
};

const INITIAL_PROFILE = {...EMPTY_PROFILE, ...demoState?.profile};
const INITIAL_PLAN = demoState?.plan ?? [];

function loadProfile() {
    const saved = storage.get(PROFILE_KEY, {});
    // Files still "processing" when the page closed never finished; drop them.
    const files = (saved.files || []).filter((file) => file.status === 'processed');
    return {...INITIAL_PROFILE, ...saved, files};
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
    if (result.kind === 'cv') return `CV · ${result.skills.length} skills found`;
    const graded = result.modules.filter((m) => m.grade != null).length;
    return `Read ${result.modules.length} modules · ${sumOf(result.modules, 'ects')} ECTS · ${graded} with grades`;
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
        files: updateFile(profile.files, fileId, {status: 'processed', kind: result.kind, description: describeDocument(result)}),
    };
}

function updateFile(files, fileId, patch) {
    return files.map((file) => (file.id === fileId ? {...file, ...patch} : file));
}

// --- Provider ----------------------------------------------------------------

const AppStateContext = createContext(null);

export function AppStateProvider({children}) {
    const [profile, setProfile] = useState(loadProfile);
    const [plan, setPlan] = useState(() => storage.get(PLAN_KEY, INITIAL_PLAN));

    useEffect(() => storage.set(PROFILE_KEY, profile), [profile]);
    useEffect(() => storage.set(PLAN_KEY, plan), [plan]);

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
            setProfile((p) => ({...p, files: updateFile(p.files, fileId, {status: 'error', description: err.message})}));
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
