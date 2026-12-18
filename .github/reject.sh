message=$1
shift

if git grep -nP "$@"; then
    echo "$message"
    exit 1
else
    test "$?" -eq 1
fi
