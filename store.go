package main

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// Store keeps each project as one JSON document plus its images on disk:
//
//	<dir>/projects/<id>/project.json
//	<dir>/projects/<id>/img/<name>
//	<dir>/trash/<id>-<unix>/        deleted projects are moved here, never removed
//
// The browser owns the shape of a project. The server only enforces id, rev,
// createdAt and updatedAt, a size limit, and that it is a JSON object.
type Store struct {
	dir string
	mu  sync.Mutex
	now func() time.Time
	// Unreferenced images younger than this survive a save, so an upload that
	// is not yet in the saved project is not collected.
	imageGrace time.Duration
}

var (
	idRe      = regexp.MustCompile(`^[a-z0-9]{10}$`)
	imageRe   = regexp.MustCompile(`^[0-9a-f]{16}\.(jpg|png|webp)$`)
	errNoProj = errors.New("project not found")
	errStale  = errors.New("project changed since you loaded it")
)

func NewStore(dir string) (*Store, error) {
	for _, d := range []string{filepath.Join(dir, "projects"), filepath.Join(dir, "trash")} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return nil, err
		}
	}
	return &Store{dir: dir, now: time.Now, imageGrace: time.Hour}, nil
}

func randHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func newID() string {
	const alpha = "abcdefghijklmnopqrstuvwxyz0123456789"
	b := make([]byte, 10)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	for i := range b {
		b[i] = alpha[int(b[i])%len(alpha)]
	}
	return string(b)
}

func (s *Store) projDir(id string) string  { return filepath.Join(s.dir, "projects", id) }
func (s *Store) projFile(id string) string { return filepath.Join(s.projDir(id), "project.json") }
func (s *Store) imgDir(id string) string   { return filepath.Join(s.projDir(id), "img") }

type Project = map[string]any

func (s *Store) read(id string) (Project, error) {
	if !idRe.MatchString(id) {
		return nil, errNoProj
	}
	b, err := os.ReadFile(s.projFile(id))
	if errors.Is(err, os.ErrNotExist) {
		return nil, errNoProj
	}
	if err != nil {
		return nil, err
	}
	var p Project
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.UseNumber()
	if err := dec.Decode(&p); err != nil {
		return nil, fmt.Errorf("project %s is corrupt: %w", id, err)
	}
	return p, nil
}

// writeFileAtomic writes to a temp file in the same folder, then renames it.
func writeFileAtomic(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return os.Rename(tmp.Name(), path)
}

func (s *Store) write(id string, p Project) error {
	b, err := json.MarshalIndent(p, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(s.projFile(id), b)
}

func revOf(p Project) int64 {
	switch v := p["rev"].(type) {
	case json.Number:
		n, _ := v.Int64()
		return n
	case float64:
		return int64(v)
	case int64:
		return v
	case int:
		return int64(v)
	}
	return 0
}

func (s *Store) stamp() string { return s.now().UTC().Format(time.RFC3339) }

func (s *Store) Create(name string) (Project, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	name = strings.TrimSpace(name)
	if name == "" {
		name = "My wall"
	}
	if len(name) > 80 {
		name = name[:80]
	}
	id := newID()
	if err := os.MkdirAll(s.imgDir(id), 0o755); err != nil {
		return nil, err
	}
	now := s.stamp()
	p := Project{
		"id": id, "name": name, "rev": 1, "createdAt": now, "updatedAt": now,
		"frames": []any{}, "wall": nil, "layouts": []any{},
	}
	return p, s.write(id, p)
}

func (s *Store) Get(id string) (Project, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.read(id)
}

// Put replaces a project. p["rev"] must equal the stored rev, otherwise errStale.
func (s *Store) Put(id string, p Project) (Project, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cur, err := s.read(id)
	if err != nil {
		return nil, err
	}
	if revOf(p) != revOf(cur) {
		return nil, errStale
	}
	p["id"] = id
	p["rev"] = revOf(cur) + 1
	p["createdAt"] = cur["createdAt"]
	p["updatedAt"] = s.stamp()
	if err := s.write(id, p); err != nil {
		return nil, err
	}
	s.collectImages(id, p)
	return p, nil
}

// collectImages removes image files the project no longer mentions, once they
// are older than imageGrace.
func (s *Store) collectImages(id string, p Project) {
	used := map[string]bool{}
	var walk func(v any)
	walk = func(v any) {
		switch t := v.(type) {
		case string:
			if imageRe.MatchString(t) {
				used[t] = true
			}
		case map[string]any:
			for _, x := range t {
				walk(x)
			}
		case []any:
			for _, x := range t {
				walk(x)
			}
		}
	}
	walk(p)
	entries, err := os.ReadDir(s.imgDir(id))
	if err != nil {
		return
	}
	for _, e := range entries {
		if used[e.Name()] || !imageRe.MatchString(e.Name()) {
			continue
		}
		info, err := e.Info()
		if err != nil || s.now().Sub(info.ModTime()) < s.imageGrace {
			continue
		}
		os.Remove(filepath.Join(s.imgDir(id), e.Name()))
	}
}

func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := s.read(id); err != nil {
		return err
	}
	dst := filepath.Join(s.dir, "trash", fmt.Sprintf("%s-%d", id, s.now().Unix()))
	return os.Rename(s.projDir(id), dst)
}

type Summary struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	UpdatedAt string `json:"updatedAt"`
	Frames    int    `json:"frames"`
	Layouts   int    `json:"layouts"`
	Thumb     string `json:"thumb,omitempty"`
}

func (s *Store) List() ([]Summary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	entries, err := os.ReadDir(filepath.Join(s.dir, "projects"))
	if err != nil {
		return nil, err
	}
	out := []Summary{}
	for _, e := range entries {
		if !e.IsDir() || !idRe.MatchString(e.Name()) {
			continue
		}
		p, err := s.read(e.Name())
		if err != nil {
			continue
		}
		sum := Summary{ID: e.Name()}
		sum.Name, _ = p["name"].(string)
		sum.UpdatedAt, _ = p["updatedAt"].(string)
		frames, _ := p["frames"].([]any)
		layouts, _ := p["layouts"].([]any)
		sum.Frames, sum.Layouts = len(frames), len(layouts)
		if w, ok := p["wall"].(map[string]any); ok {
			sum.Thumb, _ = w["image"].(string)
		}
		if sum.Thumb == "" {
			for _, f := range frames {
				if fm, ok := f.(map[string]any); ok {
					if img, _ := fm["image"].(string); img != "" {
						sum.Thumb = img
						break
					}
				}
			}
		}
		out = append(out, sum)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].UpdatedAt > out[j].UpdatedAt })
	return out, nil
}

var imageExt = map[string]string{"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}

// SaveImage stores an uploaded image and returns its file name. The type is
// taken from the bytes, not from the request.
func (s *Store) SaveImage(id string, data []byte) (string, error) {
	if _, err := s.Get(id); err != nil {
		return "", err
	}
	ext, ok := imageExt[sniffImage(data)]
	if !ok {
		return "", errors.New("only JPEG, PNG or WebP images")
	}
	name := randHex(8) + "." + ext
	if err := os.MkdirAll(s.imgDir(id), 0o755); err != nil {
		return "", err
	}
	return name, writeFileAtomic(filepath.Join(s.imgDir(id), name), data)
}

func sniffImage(b []byte) string {
	switch {
	case len(b) > 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF:
		return "image/jpeg"
	case len(b) > 8 && bytes.Equal(b[:8], []byte("\x89PNG\r\n\x1a\n")):
		return "image/png"
	case len(b) > 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		return "image/webp"
	}
	return ""
}

// ImagePath returns the on-disk path of a project image, or "" if the names are invalid.
func (s *Store) ImagePath(id, name string) string {
	if !idRe.MatchString(id) || !imageRe.MatchString(name) {
		return ""
	}
	return filepath.Join(s.imgDir(id), name)
}
