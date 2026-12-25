// UI -> BE conversion

export function toProfilePayload(profile) {
    return {
        interest_text: profile.interestText,
        target_ects: profile.targetEcts ?? null,
        language_pref: profile.languagePref || 'any',
        completed_courses: profile.completedCourses.map(toCompletedCoursePayload),
        skills: profile.skills.map((skill) => skill.name),
        commitments: profile.commitments.map(({label, day, start, end}) => ({label, day, start, end})),
        priorities: profile.priorities || {},
    };
}

function toCompletedCoursePayload(course) {
    return {
        module_id: course.id,
        name: course.name,
        ects: Number(course.ects) || 0,
        grade: course.grade ? Number(course.grade) : null,
        semester: course.semester || null,
        course_type: course.type || null,
        exam_style: course.exam_style || null,
    };
}

const PROFILE_FIELDS = {
    firstName: 'first_name',
    lastName: 'last_name',
    email: 'email',
    githubUser: 'github_user',
    degreeProgram: 'degree_program',
    faculty: 'faculty',
    currentSemester: 'current_semester',
    targetGraduation: 'target_graduation',
    degreeEcts: 'degree_ects',
    specialization: 'specialization',
    preferredLanguage: 'preferred_language',
    timeCommitment: 'time_commitment',
    interestText: 'interest_text',
    targetEcts: 'target_ects',
    languagePref: 'language_pref',
};

export function toSavedProfilePayload(profile) {
    const payload = Object.fromEntries(
        Object.entries(PROFILE_FIELDS).map(([ui, api]) => [api, profile[ui]]),
    );
    const documents = profile.files.filter((file) => file.status === 'processed');
    return {
        ...payload,
        documents: documents.map(({id, name, size, kind, description}) => ({
            id, name, size: size ?? null, kind: kind ?? null, description: description ?? null,
        })),
        completed_courses: profile.completedCourses.map((course) => ({
            ...toCompletedCoursePayload(course),
            source: course.source ?? null,
        })),
        skills: profile.skills.map(({name, level, source}) => ({name, level: level ?? null, source: source ?? null})),
        commitments: profile.commitments.map(({label, day, start, end}) => ({label, day, start, end})),
        priorities: profile.priorities || {},
    };
}

export function fromUserData({username, saved, profile, plan}) {
    const fields = Object.fromEntries(
        Object.entries(PROFILE_FIELDS).map(([ui, api]) => [ui, profile[api]]),
    );
    return {
        username,
        saved,
        plan,
        profile: {
            ...fields,
            files: profile.documents.map((doc) => ({...withoutNulls(doc), status: 'processed'})),
            completedCourses: profile.completed_courses.map((course) => withoutNulls({
                id: course.module_id,
                name: course.name,
                ects: course.ects,
                grade: course.grade == null ? '' : course.grade.toFixed(1),
                semester: course.semester,
                type: course.course_type,
                exam_style: course.exam_style,
                source: course.source,
            })),
            skills: profile.skills.map(withoutNulls),
            commitments: profile.commitments,
            priorities: profile.priorities || {},
        },
    };
}

function withoutNulls(object) {
    return Object.fromEntries(Object.entries(object).filter(([, value]) => value != null));
}
