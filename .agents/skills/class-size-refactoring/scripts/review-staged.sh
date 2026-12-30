#!/usr/bin/env bash
# Report staged risks in a single Maven module. No source or index mutations.
set -euo pipefail
if [[ ! -d src/main/java || -n $(git rev-parse --show-prefix) ]]; then
  echo 'Run from the Git root of a Java module, e.g. invest-track-app.' >&2
  exit 2
fi
git diff --cached --check
git diff --cached --stat -- src/main
while IFS= read -r -d '' file; do
  lines=$(git show ":$file" | awk 'END {print NR}')
  if (( lines > 500 )); then
    printf 'Review functional logic in %s (%s physical lines).\n' "$file" "$lines"
  fi
done < <(git diff --cached --name-only -z --diff-filter=ACMR -- 'src/main/java/*.java')

git diff --cached --name-only --no-renames -- src/main |
  awk '/\/(model|entity|repository|resources)\/|\.(sql|ddl)$/ {print "Review persistence or configuration in " $0}'
git diff --cached --no-color --no-ext-diff --unified=0 -- 'src/main/java/*.java' |
  awk '/^--- a\// || /^\+\+\+ b\// {file=substr($0,7); next}
       /^[+-]/ {
         if (/@[A-Za-z]*Mapping|extends .*Controller/) review("routes and base controller")
         if (/\.(findById|findAllById|deleteById|loadById)\(/) review("owner and deletion scope")
         if (/@Transactional|synchronized/) review("transaction or lock boundary")
         if (/@(Entity|Table|Column|JoinColumn|ManyToOne|OneToMany|ManyToMany|OneToOne)([^a-zA-Z]|$)/) review("persistence mapping")
       }
       function review(reason) {
         if (!seen[file,reason]++) print "Review " reason " in " file
       }'
