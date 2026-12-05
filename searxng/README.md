# SearXNG (optional local search engine)

**English** · [Español](README.es.md)

[SearXNG](https://github.com/searxng/searxng) is a metasearch engine that runs on your PC and queries Google, Bing, DuckDuckGo,
Wikipedia and others at once, with no API keys or limits. Local AI UI can use it instead of DuckDuckGo.

1. Install and open [Docker Desktop](https://www.docker.com/products/docker-desktop/).
2. Run `iniciar-searxng.bat` (*iniciar* = start): it creates the `searxng` container at `http://127.0.0.1:8888` with this folder's
   `settings.yml` (which enables the JSON format the app needs) and sets it to start with Docker.
3. In the app: Settings → Web search engine → **SearXNG** → Test web search.

`settings.yml` has a random `secret_key` specific to this installation; if you publish the project you can replace it with any
other long string.
