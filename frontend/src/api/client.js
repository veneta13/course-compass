import {httpApi} from './http';
import {fromUserData, toProfilePayload, toSavedProfilePayload} from './payload';

// if demo mode is enabled no BE
const demo = import.meta.env.VITE_DEMO === 'true' ? await import('../demo') : null;
const backend = demo ? demo.api : httpApi;

export const api = {
    logIn: (credentials) => backend.logIn(credentials),
    signUp: (credentials) => backend.signUp(credentials),
    logOut: () => backend.logOut(),
    listCourses: () => backend.listCourses(),
    getCourse: (courseId) => backend.getCourse(courseId),
    // {module code: course_id} for the codes that have a course this semester
    findModuleCourses: (codes) => (codes.length ? backend.findModuleCourses(codes) : Promise.resolve({})),
    getRecommendations: (profile) => backend.getRecommendations(toProfilePayload(profile)),
    getCourseMatch: (courseId, profile) => backend.getCourseMatch(courseId, toProfilePayload(profile)),
    getProfileInsights: (profile) => backend.getProfileInsights(toProfilePayload(profile)),
    uploadDocument: (file) => backend.uploadDocument(file),
    submitReview: (courseId, review) => backend.submitReview(courseId, review),
    uploadGradeDistribution: (courseId, upload) => backend.uploadGradeDistribution(courseId, upload),
    getUserData: async () => fromUserData(await backend.getUserData()),
    saveProfile: (profile, options) => backend.saveProfile(toSavedProfilePayload(profile), options),
    savePlan: (courseIds, options) => backend.savePlan(courseIds, options),
};

export function profileKey(profile) {
    return JSON.stringify(toProfilePayload(profile));
}

export function savedProfileKey(profile) {
    return JSON.stringify(toSavedProfilePayload(profile));
}

export const demoState = demo ? {profile: demo.DEMO_PROFILE, plan: demo.DEMO_PLAN} : null;
