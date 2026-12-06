import { useRef } from 'react';
import { useController, type UseFormReturn } from 'react-hook-form';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ProfileSocialIcon } from '@/components/ui/profile-social-icon';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { ProfileSettingsData } from '@/lib/profile-settings-form';
import type { profileSocialCopy } from '@/lib/profile-social-copy';
import { profileSocialPlatformIds, profileSocialPlatforms, type ProfileSocialPlatform } from '@workspace/seo-shared/profile-social-links';

type Props = {
  form: UseFormReturn<ProfileSettingsData>;
  copy: ReturnType<typeof profileSocialCopy>;
  direction: 'ltr' | 'rtl';
  inputClass: string;
  switchClass: string;
  selectTriggerClass: string;
  selectContentClass: string;
  selectItemClass: string;
};

export function ProfileSocialSettings({ form, copy, direction, inputClass, switchClass, selectTriggerClass, selectContentClass, selectItemClass }: Props) {
  const { field: { value: links, onChange: changeLinks } } = useController({ control: form.control, name: 'profileSocial.links' });
  const enabled = form.watch('profileSocial.enabled');
  const isPublic = form.watch('is_public_profile');
  const errors = form.formState.errors.profileSocial?.links;
  const newField = useRef<ProfileSocialPlatform>(undefined);
  const available = profileSocialPlatformIds.filter(platform => !(platform in links));

  function add(platform: ProfileSocialPlatform) {
    newField.current = platform;
    changeLinks({ ...links, [platform]: '' });
  }

  function remove(platform: ProfileSocialPlatform) {
    const updatedLinks = { ...links };
    delete updatedLinks[platform];
    form.clearErrors(`profileSocial.links.${platform}`);
    changeLinks(updatedLinks);
  }

  return <>
    <h3 id="profile-social-title" className="text-sm font-bold">{copy.title}</h3>
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label htmlFor="profile-social-enabled" className="text-sm">{copy.show}</Label>
        {!isPublic && <p id="profile-social-private" className="mt-1 text-sm text-[#a3a3a3]">{copy.private}</p>}
      </div>
      <Switch id="profile-social-enabled" className={switchClass} checked={isPublic && enabled}
        disabled={!isPublic} aria-describedby={isPublic ? undefined : 'profile-social-private'}
        onCheckedChange={enabled => form.setValue('profileSocial.enabled', enabled, { shouldDirty: true })} />
    </div>
    {profileSocialPlatformIds.filter(platform => platform in links).map(platform => {
      const name = profileSocialPlatforms[platform];
      const id = `profile-social-${platform}`;
      return <div key={platform} className="min-w-0">
        <Label htmlFor={id} className="mb-2 flex items-center gap-2 text-sm font-medium">
          <ProfileSocialIcon platform={platform} />{copy.link.replace('{platform}', name)}
        </Label>
        <div className="flex items-center gap-2">
          <Input id={id} className={`${inputClass} min-w-0`} dir="ltr" inputMode="url" autoComplete="url"
            autoCapitalize="none" spellCheck={false} maxLength={512} placeholder="https://"
            aria-invalid={!!errors?.[platform]} aria-describedby={errors?.[platform] ? `${id}-error` : undefined}
            value={links[platform] ?? ''} onChange={event => changeLinks({ ...links, [platform]: event.target.value })} ref={input => {
              if (input && newField.current === platform) {
                newField.current = undefined;
                requestAnimationFrame(() => { if (input.isConnected) input.focus(); });
              }
            }} />
          <Button type="button" variant="ghost" className="size-11 shrink-0 border border-white/10"
            aria-label={copy.remove.replace('{platform}', name)} onClick={() => remove(platform)}>
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
        {errors?.[platform] && <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-[#ff91aa]">{errors[platform]?.message}</p>}
      </div>;
    })}
    {available.length > 0 && <Select dir={direction} value="" onValueChange={(platform: ProfileSocialPlatform) => add(platform)}>
      <SelectTrigger aria-label={copy.add} className={`${selectTriggerClass} max-w-sm`}><SelectValue placeholder={copy.add} /></SelectTrigger>
      <SelectContent align="start" className={selectContentClass}>
        {available.map(platform => <SelectItem key={platform} value={platform} textValue={profileSocialPlatforms[platform]} className={selectItemClass}>
          <span className="flex items-center gap-2.5">
            <ProfileSocialIcon platform={platform} />{profileSocialPlatforms[platform]}
          </span>
        </SelectItem>)}
      </SelectContent>
    </Select>}
  </>;
}
