#!/usr/bin/env bash
# Which commit a run is allowed to build.
#
# The rule: build a commit that is on main, and never a commit that was never main. The old
# form of the rule was equality - HEAD had to be exactly the commit the dispatch named - and
# on 1 Jan that refused a whole run before it started: the dispatch named 0c06786, the bot
# committed a run log to main at 18:31:20Z, and the run checked out 0c06786 while main had
# moved to 2e7a087. Ten minutes of runner time, and the deploy the day was waiting for, lost
# to a commit that touches no code.
#
# So: HEAD must be on main, and it may be ahead of the commit the dispatch named as long as
# that commit is an ancestor of HEAD. A commit that was never main, or a HEAD that is not
# descended from the one asked for, is still refused.
#
#   buildguard.sh <head> <want> <main>
set -uo pipefail
HEAD_SHA="${1:?head sha}"
WANT="${2:?want sha}"
MAIN_SHA="${3:?main sha}"

# On main first: the check that has to hold whatever else is true.
if [ "$HEAD_SHA" != "$MAIN_SHA" ] && ! git merge-base --is-ancestor "$HEAD_SHA" "$MAIN_SHA" 2>/dev/null; then
  echo "::error::refusing to build: HEAD $HEAD_SHA is not on main"
  exit 1
fi

if [ "$HEAD_SHA" = "$WANT" ]; then
  echo "HEAD $HEAD_SHA is the commit the run was told to build"
  exit 0
fi

if git merge-base --is-ancestor "$WANT" "$HEAD_SHA" 2>/dev/null; then
  echo "HEAD $HEAD_SHA is ahead of $WANT and on main: building it"
  exit 0
fi

echo "::error::refusing to build: HEAD $HEAD_SHA is not $WANT and does not descend from it"
exit 1
