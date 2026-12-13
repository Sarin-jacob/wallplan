// Wallplan: plan a wall of picture frames on a photo of the real wall.
// The server stores projects (JSON) and their photos, and serves the built web app.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type config struct {
	addr         string
	dataDir      string
	staticDir    string
	maxUploadMB  int64
	maxProjectKB int64
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func envInt(k string, def int64) int64 {
	if v, err := strconv.ParseInt(os.Getenv(k), 10, 64); err == nil && v > 0 {
		return v
	}
	return def
}

func loadConfig() config {
	return config{
		addr:         env("ADDR", ":8080"),
		dataDir:      env("DATA_DIR", "./data"),
		staticDir:    env("STATIC_DIR", "./web/dist"),
		maxUploadMB:  envInt("MAX_UPLOAD_MB", 20),
		maxProjectKB: envInt("MAX_PROJECT_KB", 2048),
	}
}

func main() {
	health := flag.Bool("health", false, "check that a running server answers /health, then exit (for Docker healthchecks)")
	flag.Parse()
	cfg := loadConfig()
	if *health {
		os.Exit(healthcheck(cfg.addr))
	}
	st, err := NewStore(cfg.dataDir)
	if err != nil {
		log.Fatalf("data dir: %v", err)
	}
	srv := &http.Server{
		Addr:              cfg.addr,
		Handler:           logRequests(newHandler(st, cfg)),
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Printf("wallplan listening on %s (data %s, static %s)", cfg.addr, cfg.dataDir, cfg.staticDir)
	log.Fatal(srv.ListenAndServe())
}

func healthcheck(addr string) int {
	port := addr[strings.LastIndex(addr, ":")+1:]
	c := http.Client{Timeout: 3 * time.Second}
	res, err := c.Get("http://127.0.0.1:" + port + "/health")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}

func logRequests(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || strings.HasPrefix(r.URL.Path, "/api/") && !strings.Contains(r.URL.Path, "/img/") {
			if r.URL.Path != "/health" {
				log.Printf("%s %s", r.Method, r.URL.Path)
			}
		}
		h.ServeHTTP(w, r)
	})
}

func sendJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func sendErr(w http.ResponseWriter, code int, msg string) {
	sendJSON(w, code, map[string]string{"error": msg})
}

func storeErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, errNoProj):
		sendErr(w, http.StatusNotFound, err.Error())
	case errors.Is(err, errStale):
		sendErr(w, http.StatusConflict, err.Error())
	default:
		log.Printf("error: %v", err)
		sendErr(w, http.StatusInternalServerError, "server error")
	}
}

func newHandler(st *Store, cfg config) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		sendJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})

	mux.HandleFunc("GET /api/projects", func(w http.ResponseWriter, r *http.Request) {
		list, err := st.List()
		if err != nil {
			storeErr(w, err)
			return
		}
		sendJSON(w, http.StatusOK, list)
	})

	mux.HandleFunc("POST /api/projects", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Name string `json:"name"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
			sendErr(w, http.StatusBadRequest, "bad JSON")
			return
		}
		p, err := st.Create(body.Name)
		if err != nil {
			storeErr(w, err)
			return
		}
		sendJSON(w, http.StatusCreated, p)
	})

	mux.HandleFunc("GET /api/projects/{id}", func(w http.ResponseWriter, r *http.Request) {
		p, err := st.Get(r.PathValue("id"))
		if err != nil {
			storeErr(w, err)
			return
		}
		sendJSON(w, http.StatusOK, p)
	})

	mux.HandleFunc("PUT /api/projects/{id}", func(w http.ResponseWriter, r *http.Request) {
		limit := cfg.maxProjectKB * 1024
		b, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
		if err != nil {
			sendErr(w, http.StatusBadRequest, "could not read body")
			return
		}
		if int64(len(b)) > limit {
			sendErr(w, http.StatusRequestEntityTooLarge, fmt.Sprintf("project is larger than %d KB", cfg.maxProjectKB))
			return
		}
		var p Project
		dec := json.NewDecoder(bytes.NewReader(b))
		dec.UseNumber()
		if err := dec.Decode(&p); err != nil || p == nil {
			sendErr(w, http.StatusBadRequest, "body must be a JSON object")
			return
		}
		out, err := st.Put(r.PathValue("id"), p)
		if err != nil {
			storeErr(w, err)
			return
		}
		sendJSON(w, http.StatusOK, out)
	})

	mux.HandleFunc("DELETE /api/projects/{id}", func(w http.ResponseWriter, r *http.Request) {
		if err := st.Delete(r.PathValue("id")); err != nil {
			storeErr(w, err)
			return
		}
		sendJSON(w, http.StatusOK, map[string]string{"deleted": r.PathValue("id")})
	})

	mux.HandleFunc("POST /api/projects/{id}/img", func(w http.ResponseWriter, r *http.Request) {
		limit := cfg.maxUploadMB << 20
		b, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
		if err != nil {
			sendErr(w, http.StatusBadRequest, "could not read upload")
			return
		}
		if int64(len(b)) > limit {
			sendErr(w, http.StatusRequestEntityTooLarge, fmt.Sprintf("image is larger than %d MB", cfg.maxUploadMB))
			return
		}
		name, err := st.SaveImage(r.PathValue("id"), b)
		if errors.Is(err, errNoProj) {
			storeErr(w, err)
			return
		}
		if err != nil {
			sendErr(w, http.StatusBadRequest, err.Error())
			return
		}
		sendJSON(w, http.StatusCreated, map[string]string{"name": name})
	})

	mux.HandleFunc("GET /api/projects/{id}/img/{name}", func(w http.ResponseWriter, r *http.Request) {
		path := st.ImagePath(r.PathValue("id"), r.PathValue("name"))
		if path == "" {
			http.NotFound(w, r)
			return
		}
		// Names are random and never reused, so the bytes never change.
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		http.ServeFile(w, r, path)
	})

	mux.Handle("/api/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sendErr(w, http.StatusNotFound, "no such API route")
	}))

	static := http.FileServer(http.Dir(cfg.staticDir))
	mux.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if _, err := os.Stat(filepath.Join(cfg.staticDir, "index.html")); err != nil {
			http.Error(w, "web app not built: run `npm run build` in web/", http.StatusServiceUnavailable)
			return
		}
		static.ServeHTTP(w, r)
	}))
	return mux
}
