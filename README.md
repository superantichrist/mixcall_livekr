# 콜·믹스 사전

[사이트 열기](https://superantichrist.github.io/mixcall_livekr/)

공개 [콜 / 믹스 기본 가이드](https://docs.google.com/spreadsheets/d/1nAeHdh_Cs3LjyeWHxtI17LJQBCTMF-qloiw3MU8K5jY/htmlview#gid=1899659035)의 9개 탭을 모바일에서 검색하고 읽는 정적 웹사이트입니다.

- 원본 207행을 추출했습니다. 이름과 본문이 동일한 12개 중복을 합쳐 검색 화면에는 195개 항목을 보여줍니다.
- 원문 표현이 다른 항목은 합치거나 임의로 고치지 않습니다. 항목별 원본 탭과 행 링크를 제공합니다.
- 이름·본문·원본 출처·콤보 예시 검색, 초성 검색, 공백·문장부호 무시, 일부 표기 차이 검색을 지원합니다.
- 분류·종류 필터, 즐겨찾기, 18–34px 글씨, 화면 테마, 이름 자리 적용, 한 줄씩 암기, 참고 영상·관련 믹스·콤보 연결을 제공합니다.
- 즐겨찾기와 설정은 각 브라우저에 저장됩니다. 최초 방문 후 정적 자료를 오프라인으로 이용할 수 있습니다.

## 원본 자료 갱신

자동 실시간 연동이 아닌 자료 스냅샷입니다. 원본 데이터의 표현과 참고 링크는 원본 가이드에서 가져왔습니다.

```sh
python3 scripts/import-sheet.py
python3 scripts/build-site.py
```

이미 받은 파일은 `python3 scripts/import-sheet.py --xlsx /path/to/guide.xlsx`로 읽습니다. 변경한 `data.json`을 커밋하면 Pages 워크플로가 게시합니다. 원본 탭 구성이 바뀌면 import script의 매핑을 검토해야 합니다.

## 배포

`main` 변경 시 GitHub Actions가 필요한 공개 파일만 `_site`에 모아 GitHub Pages로 배포합니다. 저장소의 Pages 게시 소스는 GitHub Actions입니다. 의존성 설치나 API 키는 필요하지 않습니다.

개발 시 `python3 -m http.server`로 저장소 루트를 열 수 있습니다. 오프라인 서비스 워커는 HTTPS 배포 환경에서 등록됩니다.
