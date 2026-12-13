package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

var jpeg = append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, bytes.Repeat([]byte{1}, 64)...)

func setup(t *testing.T) (*Store, *httptest.Server) {
	t.Helper()
	dir := t.TempDir()
	st, err := NewStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	static := filepath.Join(dir, "static")
	os.MkdirAll(static, 0o755)
	os.WriteFile(filepath.Join(static, "index.html"), []byte("<!doctype html>app"), 0o644)
	cfg := config{dataDir: dir, staticDir: static, maxUploadMB: 1, maxProjectKB: 4}
	srv := httptest.NewServer(newHandler(st, cfg))
	t.Cleanup(srv.Close)
	return st, srv
}

func do(t *testing.T, method, url string, body []byte) (*http.Response, map[string]any) {
	t.Helper()
	req, _ := http.NewRequest(method, url, bytes.NewReader(body))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out map[string]any
	json.NewDecoder(res.Body).Decode(&out)
	return res, out
}

func TestCreateGetPutRevision(t *testing.T) {
	_, srv := setup(t)
	res, p := do(t, "POST", srv.URL+"/api/projects", []byte(`{"name":"Living room"}`))
	if res.StatusCode != 201 || p["name"] != "Living room" || p["rev"].(float64) != 1 {
		t.Fatalf("create: %d %v", res.StatusCode, p)
	}
	id := p["id"].(string)

	p["frames"] = []any{map[string]any{"id": "f1", "w": 30.5}}
	b, _ := json.Marshal(p)
	res, out := do(t, "PUT", srv.URL+"/api/projects/"+id, b)
	if res.StatusCode != 200 || out["rev"].(float64) != 2 {
		t.Fatalf("put: %d %v", res.StatusCode, out)
	}
	// Saving again with the old rev is refused, so two devices can't overwrite each other.
	res, _ = do(t, "PUT", srv.URL+"/api/projects/"+id, b)
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("stale put: want 409, got %d", res.StatusCode)
	}
	_, got := do(t, "GET", srv.URL+"/api/projects/"+id, nil)
	if fr := got["frames"].([]any)[0].(map[string]any); fr["w"].(float64) != 30.5 {
		t.Fatalf("frame not stored: %v", got)
	}
}

func TestPutKeepsServerFields(t *testing.T) {
	_, srv := setup(t)
	_, p := do(t, "POST", srv.URL+"/api/projects", nil)
	id := p["id"].(string)
	created := p["createdAt"]
	b, _ := json.Marshal(map[string]any{"rev": 1, "id": "zzzzzzzzzz", "createdAt": "1999", "name": "x"})
	_, out := do(t, "PUT", srv.URL+"/api/projects/"+id, b)
	if out["id"] != id || out["createdAt"] != created || out["name"] != "x" {
		t.Fatalf("server fields not kept: %v", out)
	}
}

func TestBadInput(t *testing.T) {
	_, srv := setup(t)
	_, p := do(t, "POST", srv.URL+"/api/projects", nil)
	id := p["id"].(string)
	cases := []struct {
		method, path string
		body         []byte
		want         int
	}{
		{"GET", "/api/projects/../../etc", nil, 404},
		{"GET", "/api/projects/ABCDEFGHIJ", nil, 404},
		{"PUT", "/api/projects/" + id, []byte(`[1,2]`), 400},
		{"PUT", "/api/projects/" + id, []byte(`{"rev":1,"pad":"` + string(bytes.Repeat([]byte("a"), 5000)) + `"}`), 413},
		{"POST", "/api/projects/" + id + "/img", []byte("<svg onload=alert(1)>"), 400},
		{"POST", "/api/projects/" + id + "/img", append(jpeg, bytes.Repeat([]byte{0}, 1<<20)...), 413},
		{"POST", "/api/projects/aaaaaaaaaa/img", jpeg, 404},
		{"GET", "/api/projects/" + id + "/img/..%2fproject.json", nil, 404},
		{"GET", "/api/nope", nil, 404},
	}
	for _, c := range cases {
		res, _ := do(t, c.method, srv.URL+c.path, c.body)
		if res.StatusCode != c.want {
			t.Errorf("%s %s: want %d, got %d", c.method, c.path, c.want, res.StatusCode)
		}
	}
}

func TestImageUploadServeAndCollect(t *testing.T) {
	st, srv := setup(t)
	_, p := do(t, "POST", srv.URL+"/api/projects", nil)
	id := p["id"].(string)
	_, a := do(t, "POST", srv.URL+"/api/projects/"+id+"/img", jpeg)
	_, b := do(t, "POST", srv.URL+"/api/projects/"+id+"/img", jpeg)
	keep, drop := a["name"].(string), b["name"].(string)

	res, err := http.Get(srv.URL + "/api/projects/" + id + "/img/" + keep)
	if err != nil || res.StatusCode != 200 || res.Header.Get("Content-Type") != "image/jpeg" {
		t.Fatalf("serve image: %v %v", err, res)
	}
	res.Body.Close()

	// Unreferenced images survive while young, and are removed once old.
	p["frames"] = []any{map[string]any{"image": keep}}
	pb, _ := json.Marshal(p)
	do(t, "PUT", srv.URL+"/api/projects/"+id, pb)
	if _, err := os.Stat(st.ImagePath(id, drop)); err != nil {
		t.Fatal("young unreferenced image was removed")
	}
	st.now = func() time.Time { return time.Now().Add(2 * time.Hour) }
	p["rev"] = 2
	pb, _ = json.Marshal(p)
	do(t, "PUT", srv.URL+"/api/projects/"+id, pb)
	if _, err := os.Stat(st.ImagePath(id, drop)); !os.IsNotExist(err) {
		t.Fatal("old unreferenced image was kept")
	}
	if _, err := os.Stat(st.ImagePath(id, keep)); err != nil {
		t.Fatal("referenced image was removed")
	}
}

func TestListAndDeleteToTrash(t *testing.T) {
	st, srv := setup(t)
	_, p := do(t, "POST", srv.URL+"/api/projects", []byte(`{"name":"Hall"}`))
	id := p["id"].(string)
	res, err := http.Get(srv.URL + "/api/projects")
	if err != nil {
		t.Fatal(err)
	}
	var list []Summary
	json.NewDecoder(res.Body).Decode(&list)
	res.Body.Close()
	if len(list) != 1 || list[0].Name != "Hall" {
		t.Fatalf("list: %v", list)
	}
	do(t, "DELETE", srv.URL+"/api/projects/"+id, nil)
	if _, err := st.Get(id); err != errNoProj {
		t.Fatalf("deleted project still readable: %v", err)
	}
	trash, _ := os.ReadDir(filepath.Join(st.dir, "trash"))
	if len(trash) != 1 {
		t.Fatalf("project not moved to trash: %v", trash)
	}
}

func TestStaticAndHealth(t *testing.T) {
	_, srv := setup(t)
	res, _ := http.Get(srv.URL + "/")
	if res.StatusCode != 200 || res.Header.Get("Cache-Control") != "no-cache" {
		t.Fatalf("index: %d %s", res.StatusCode, res.Header.Get("Cache-Control"))
	}
	res, _ = http.Get(srv.URL + "/health")
	if res.StatusCode != 200 {
		t.Fatalf("health: %d", res.StatusCode)
	}
}
