// UI -> BE conversion

export function toProfilePayload(profile) {
    return {
        interest_text: profile.interestText,
        target_ects: profile.targetEcts ?? null,
        max_hours_per_week: profile.maxHoursPerWeek ?? null,
        language_pref: profile.languagePref || 'any',
        completed_courses: profile.completedCourses.map(toCompletedCoursePayload),
        skills: profile.skills.map((skill) => skill.name),
        commitments: profile.commitments.map(({label, day, start, end}) => ({label, day, start, end})),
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
