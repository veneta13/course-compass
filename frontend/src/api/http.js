// Calls the FastAPI backend at API_URL

import {API_URL, CURRENT_SEMESTER, DEGREE} from '../config';

export class ApiError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}


async function readErrorMessage(response) {
    try {
        const {detail} = await response.json();
        return typeof detail === 'string' ? detail : detail?.[0]?.msg || response.statusText;
    } catch {
        return response.statusText;
    }
}

async function request(method, path, body, {keepalive = false} = {}) {
    const isJson = body && !(body instanceof FormData);
    const response = await fetch(`${API_URL}${path}`, {
        method,
        headers: isJson ? {'Content-Type': 'application/json'} : undefined,
        body: isJson ? JSON.stringify(body) : body,
        credentials: 'same-origin', // sends the session cookie
        keepalive,
    });
    if (!response.ok) throw new ApiError(response.status, await readErrorMessage(response));
    return response.status === 204 ? null : response.json();
}

const get = (path) => request('GET', path);
const post = (path, body) => request('POST', path, body);
const put = (path, body, options) => request('PUT', path, body, options);

function formData(fields) {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    return form;
}

const coursePath = (courseId) => `/courses/${encodeURIComponent(courseId)}`;

export const httpApi = {
    logIn: (credentials) => post('/auth/login', credentials),
    signUp: (credentials) => post('/auth/signup', credentials),
    logOut: () => post('/auth/logout'),
    listCourses: () => get(`/courses?semester=${CURRENT_SEMESTER.semester}&degree_id=${DEGREE.degree_id}`),
    getCourse: (courseId) => get(coursePath(courseId)),
    findModuleCourses: (codes) => get(`/module-courses?codes=${encodeURIComponent(codes.join(','))}`),
    getRecommendations: (profile) => post('/recommendations', {profile, degree_id: DEGREE.degree_id}),
    getCourseMatch: (courseId, profile) => post(`${coursePath(courseId)}/match`, {
        profile,
        degree_id: DEGREE.degree_id
    }),
    getProfileInsights: (profile) => post('/profile/insights', {profile}),
    uploadDocument: (file) => post('/profile/documents', formData({file})),
    submitReview: (courseId, review) => post(`${coursePath(courseId)}/reviews`, review),
    uploadGradeDistribution: (courseId, {file, semester, exam_type}) =>
        post(`${coursePath(courseId)}/grade-distributions/uploads`, formData({file, semester, exam_type})),
    getUserData: () => get('/me'),
    saveProfile: (profile, options) => put('/me/profile', profile, options),
    savePlan: (courseIds, options) => put('/me/plan', {course_ids: courseIds}, options),
};
