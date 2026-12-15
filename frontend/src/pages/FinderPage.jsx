import InterestInputCard from '../components/InterestInputCard';
import TranscriptUploadCard from '../components/TranscriptUploadCard';
import PreferencesCard from '../components/PreferencesCard';
import PrioritiesCard from '../components/PrioritiesCard';
import ProfileInsightsCard from '../components/ProfileInsightsCard';
import {PageHead} from '../components/ui';
import {hasRecommendationInputs, useAppState} from '../state/AppState';
import {navigate} from '../lib/router';
import {api} from '../api/client';
import {useAsync} from '../lib/useAsync';

export default function FinderPage() {
    const {profile} = useAppState();
    const {data: courses} = useAsync(() => api.listCourses(), []);
    const readingDocuments = profile.files.some((f) => f.status === 'processing');
    const canSearch = hasRecommendationInputs(profile);

    return (
        <div>
            <PageHead
                kicker="Step 1 of 2: Your profile"
                title="Find the courses that fit you."
            />

            <div className="with-aside">
                <div>
                    <InterestInputCard/>
                    <TranscriptUploadCard/>
                    <PreferencesCard/>
                    <PrioritiesCard/>
                </div>
                <aside className="aside">
                    <ProfileInsightsCard/>
                </aside>
            </div>

            <div className="action-bar">
                <span>
                    {courses ? `${courses.length} courses offered this semester in your program` : "Loading this semester's offering…"}
                </span>
                <div className="action-bar__end">
                    <button
                        type="button"
                        onClick={() => navigate('/matches')}
                        disabled={!canSearch || readingDocuments}
                        className="btn btn--primary btn--lg"
                    >
                        {readingDocuments ? 'Reading your documents…' : 'Find my courses →'}
                    </button>
                    {!canSearch &&
                        <span className="hint">Describe your interests or upload a transcript to continue.</span>}
                </div>
            </div>
        </div>
    );
}
