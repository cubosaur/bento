import { SetCard, SwitchRow } from '../../components/SettingsKit';
import { setSubTags, useSubTags } from '../../lib/tags';

/** Settings, Plugins, Tags: the sub-tags, shown or hidden, kept on this device. The one place for
 *  it (until then also an icon in the head of the Tags page and
 *  a row at the end of every list of tags). */
export function SubTagsCard() {
  const sub = useSubTags();
  return (
    <SetCard title="Sub-tags">
      <SwitchRow title="Show sub-tags" text="Off: only the categories, on the Tags page and where a tag is picked." checked={sub} onChange={setSubTags} />
    </SetCard>
  );
}
