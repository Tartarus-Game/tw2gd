"""Download publicly shared Scratch Team starter projects, without publishing assets."""
import concurrent.futures
import hashlib
import json
import pathlib
import sys
import urllib.parse
import urllib.request
import zipfile

IDS = [10015857, 11641125, 11829803, 10015059, 10128515]


def download(url):
    request = urllib.request.Request(url, headers={"User-Agent": "tw2gd-corpus/1"})
    with urllib.request.urlopen(request, timeout=45) as response:
        return response.read()


def project(project_id, directory):
    meta = json.loads(download(f"https://api.scratch.mit.edu/projects/{project_id}"))
    if meta["author"]["username"].lower() != "scratchteam":
        raise ValueError(f"Unexpected owner for {project_id}")
    query = urllib.parse.urlencode({"token": meta["project_token"]})
    content = download(f"https://projects.scratch.mit.edu/{project_id}?{query}")
    data = json.loads(content)
    assets = {}
    for target in data["targets"]:
        for asset in target["costumes"] + target["sounds"]:
            name = asset.get("md5ext") or asset["assetId"] + "." + asset["dataFormat"]
            if not all(c.isalnum() or c == "." for c in name) or name.count(".") != 1:
                raise ValueError("Unexpected asset name")
            assets[name] = asset["assetId"]

    def get_asset(pair):
        name, digest = pair
        value = download(f"https://assets.scratch.mit.edu/internalapi/asset/{name}/get/")
        if hashlib.md5(value).hexdigest() != digest:
            raise ValueError("Unexpected asset hash: " + name)
        return name, value

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        files = list(executor.map(get_asset, assets.items()))
    with zipfile.ZipFile(directory / f"{project_id}.sb3", "x", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("project.json", content)
        for name, value in files:
            archive.writestr(name, value)
    print(project_id, meta["title"], hashlib.sha256(content).hexdigest(), flush=True)


if __name__ == "__main__":
    output = pathlib.Path(sys.argv[1])
    output.mkdir(parents=True, exist_ok=False)
    for identifier in IDS:
        project(identifier, output)
