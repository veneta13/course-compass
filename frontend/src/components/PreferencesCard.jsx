import {useAppState} from '../state/AppState';
import {Link} from '../lib/router';
import {plural} from '../lib/format';
import {Field, Section} from './ui';

export default function PreferencesCard() {
    const {profile, updateProfile} = useAppState();
    const commitmentCount = profile.commitments.length;

    return (
        <Section title="Your semester">
            <div className="stack">
                <div className="field-grid">
                    <Field label="Target ECTS">
                        <input
                            type="number"
                            min="1"
                            max="45"
                            value={profile.targetEcts}
                            onChange={(e) => updateProfile({targetEcts: Math.max(1, Number(e.target.value) || 0)})}
                            className="input"
                        />
                    </Field>
                    <Field label="Language">
                        <select
                            value={profile.languagePref}
                            onChange={(e) => updateProfile({languagePref: e.target.value})}
                            className="input"
                        >
                            <option value="any">English or German</option>
                            <option value="english">English only</option>
                        </select>
                    </Field>
                </div>
                <Link to="/plan" className="link link--small">
                    {commitmentCount
                        ? `${commitmentCount} ${plural(commitmentCount, 'commitment')} in your calendar`
                        : 'Add a job or other fixed weekly slots'}
                </Link>
            </div>
        </Section>
    );
}
