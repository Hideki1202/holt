import type { ImageRef, ProjectSummary, UserProfile } from '@holt/core';
import { useState } from 'react';
import { bridge, call } from '../api';
import { Button, Modal } from '../components/ui';
import { useImageSrc } from '../images';
import { useMutation } from '../state';

/** Preview plus "choose a file", "use a URL" and "remove" for one image. */
function ImageField({
  label,
  image,
  projectId,
  round,
  onSet,
  onClear,
}: {
  label: string;
  image: ImageRef | null | undefined;
  projectId?: string;
  round?: boolean;
  onSet(source: string): Promise<unknown>;
  onClear(): Promise<unknown>;
}) {
  const src = useImageSrc(image, projectId);
  const [url, setUrl] = useState('');

  return (
    <div className="field">
      <span>{label}</span>
      <div className="image-field">
        <div className={`image-preview${round ? ' round' : ''}`}>
          {src ? <img src={src} alt="" /> : <span className="muted small">No image</span>}
        </div>
        <div className="image-actions">
          <div className="row">
            <Button
              small
              onClick={async () => {
                const path = await bridge.pickImage();
                if (path) await onSet(path);
              }}
            >
              Choose a file…
            </Button>
            {image && (
              <Button small kind="ghost" onClick={() => onClear()}>
                Remove
              </Button>
            )}
          </div>
          <form
            className="row"
            onSubmit={async (event) => {
              event.preventDefault();
              if (url.trim()) {
                await onSet(url.trim());
                setUrl('');
              }
            }}
          >
            <input
              placeholder="or paste an image URL (https://…)"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
            <Button small type="submit" disabled={url.trim() === ''}>
              Use URL
            </Button>
          </form>
          <small className="muted">
            PNG, JPEG, WebP or GIF, up to 10 MB. Files are copied into Holt.
          </small>
        </div>
      </div>
    </div>
  );
}

export function EditProfileDialog({ profile, onClose }: { profile: UserProfile; onClose(): void }) {
  const [name, setName] = useState(profile.name);
  const [bio, setBio] = useState(profile.bio);
  const [link, setLink] = useState(profile.link);
  const { run, busy } = useMutation();

  async function save() {
    const result = await run(() => call('updateProfile', { name, bio, link }), {
      success: 'Profile saved',
    });
    if (result) onClose();
  }

  return (
    <Modal
      title="Edit profile"
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" disabled={busy || name.trim() === ''} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="form">
        <ImageField
          label="Picture"
          image={profile.avatar}
          round
          onSet={(path) => run(() => call('setAvatar', { path }), { success: 'Picture updated' })}
          onClear={() => run(() => call('clearAvatar', {}), { success: 'Picture removed' })}
        />
        <label className="field">
          <span>Name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span>Bio</span>
          <textarea
            rows={3}
            maxLength={280}
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            placeholder="A line or two about you"
          />
        </label>
        <label className="field">
          <span>Link</span>
          <input
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="https://"
          />
        </label>
      </div>
    </Modal>
  );
}

export function EditProjectDialog({
  project,
  onClose,
}: {
  project: ProjectSummary;
  onClose(): void;
}) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [link, setLink] = useState(project.link);
  const [tags, setTags] = useState(project.tags.join(', '));
  const { run, busy } = useMutation();
  const projectId = project.id;

  async function save() {
    const list = tags
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
    const result = await run(
      () => call('updateProject', { projectId, name, description, link, tags: list }),
      { success: 'Project details saved' },
    );
    if (result) onClose();
  }

  return (
    <Modal
      title={`Edit ${project.name}`}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" disabled={busy || name.trim() === ''} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="form">
        <ImageField
          label="Cover image"
          image={project.image}
          projectId={projectId}
          onSet={(path) =>
            run(() => call('setProjectImage', { projectId, path }), { success: 'Cover updated' })
          }
          onClear={() =>
            run(() => call('clearProjectImage', { projectId }), { success: 'Cover removed' })
          }
        />
        <label className="field">
          <span>Title</span>
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span>Description</span>
          <textarea
            rows={3}
            maxLength={1000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="What is this project about?"
          />
        </label>
        <label className="field">
          <span>Link</span>
          <input
            value={link}
            onChange={(event) => setLink(event.target.value)}
            placeholder="https:// (website or repository)"
          />
        </label>
        <label className="field">
          <span>Tags</span>
          <input
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="web, typescript, cli"
          />
        </label>
      </div>
    </Modal>
  );
}
