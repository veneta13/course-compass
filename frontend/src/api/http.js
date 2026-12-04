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

async function request(method, path, body) {
    const isJson = body && !(body instanceof FormData);
    const response = await fetch(`${API_URL}${path}`, {
        method,
        headers: isJson ? {'Content-Type': 'application/json'} : undefined,
        body: isJson ? JSON.stringify(body) : body,
    });
    if (!response.ok) throw new ApiError(response.status, await readErrorMessage(response));
    return response.status === 204 ? null : response.json();
}

const get = (path) => request('GET', path);
const post = (path, body) => request('POST', path, body);

function formData(fields) {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    return form;
}

const coursePath = (courseId) => `/courses/${encodeURIComponent(courseId)}`;

export const httpApi = {
    listCourses: () => get(`/courses?semester=${CURRENT_SEMESTER.semester}&degree_id=${DEGREE.degree_id}`),
    getCourse: (courseId) => get(coursePath(courseId)),
    getRecommendations: (profile) => post('/recommendations', {profile, degree_id: DEGREE.degree_id}),
    getCourseMatch: (courseId, profile) => post(`${coursePath(courseId)}/match`, {profile, degree_id: DEGREE.degree_id}),
    getProfileInsights: (profile) => post('/profile/insights', {profile}),
    uploadDocument: (file) => post('/profile/documents', formData({file})),
    submitReview: (courseId, review) => post(`${coursePath(courseId)}/reviews`, review),
    uploadGradeDistribution: (courseId, {file, semester, exam_type}) =>
        post(`${coursePath(courseId)}/grade-distributions/uploads`, formData({file, semester, exam_type})),
};
