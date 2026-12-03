"""V3.3: distinguish code quality from security without treating uncertain rules as safe."""
import re

SECURITY = 'Security'
QUALITY = 'Code Quality'
REVIEW = 'Review required'

# Explicitly reviewed non-security families. Unknown or mixed rules stay in review.
_RUFF_QUALITY = re.compile(r'^(?:E|W|F|I|N|D|ANN|COM|Q|ARG)\d+$', re.I)
_HADOLINT_QUALITY = {'DL3000','DL3003','DL3009','DL3015','DL3019','DL3025','DL3059','DL4000','DL4005'}
_SHELL_QUALITY = {'SC2034','SC2006','SC2002','SC2181','SC2236','SC2244','SC2250'}

# Exact rules reviewed for their meaning, not a scanner/severity exclusion.
# Keep every finding visible; explicit security evidence always wins.
SEMGREP_QUALITY_RULES = frozenset({
    'rules.typescript.react.portability.i18next.jsx-not-internationalized',
    'rules.typescript.react.best-practice.react-props-spreading',
    'rules.dockerfile.best-practice.avoid-apk-upgrade',
    'rules.javascript.lang.correctness.missing-template-string-indicator',
})


def coverage_type(scanner, scan_type):
    if scan_type != 'SAST':
        return scan_type
    name = (scanner or '').lower()
    if any(x in name for x in ('bandit','semgrep','fortify','codeql')):
        return 'SAST'
    if 'gitleaks' in name:
        return 'Secrets'
    if 'checkov' in name:
        return 'IaC Security'
    if any(x in name for x in ('shellcheck','hadolint','ruff','checkstyle','pmd','pylint','eslint','prettier')):
        return QUALITY
    return 'SAST'


def classify(scanner, scan_type, rule_id=None, *, security_signal=False, legacy_text=''):
    if security_signal:
        return SECURITY
    tool = (scanner or '').lower()
    if tool == 'semgrep' and scan_type == 'SAST' and rule_id in SEMGREP_QUALITY_RULES:
        return QUALITY
    if scan_type in ('Secrets','SCA','Image Scan','DAST','IaC Security') or any(x in tool for x in ('bandit','semgrep','fortify','codeql','gitleaks','checkov')):
        return SECURITY
    rule = (rule_id or '').upper()
    if not rule:
        # Recover only identifiers from known rule-documentation URLs.
        match = re.search(r'(?:hadolint/wiki/|shellcheck\.net/wiki/)((?:DL|SC)\d+)', legacy_text, re.I)
        rule = match.group(1).upper() if match else ''
        if not rule and 'ruff' in tool:
            slug = re.search(r'docs\.astral\.sh/ruff/rules/([a-z0-9-]+)',legacy_text,re.I)
            known_slugs = {'unused-import':'F401','unused-variable':'F841','undefined-name':'F821','missing-docstring':'D100','assert':'S101','hardcoded-password-string':'S105','hardcoded-password-func-arg':'S106','hardcoded-password-default':'S107'}
            if slug:
                rule = known_slugs.get(slug.group(1).lower(),'')
    if 'ruff' in tool:
        if re.fullmatch(r'S\d+', rule):
            return SECURITY
        if _RUFF_QUALITY.fullmatch(rule):
            return QUALITY
    if 'hadolint' in tool and rule in _HADOLINT_QUALITY:
        return QUALITY
    if 'shellcheck' in tool and rule in _SHELL_QUALITY:
        return QUALITY
    if 'checkstyle' in tool or 'pmd' in tool:
        # Narrow known code-maintainability rules only, not all PMD rules.
        known = {'JAVADOCTYPE','JAVADOCMETHOD','MISSINGJAVADOCMETHOD','MISSINGJAVADOCTYPE','NEWLINEATENDOFFILE','FINALPARAMETERS','PARAMETERNAME','LOCALVARIABLENAME','LONGVARIABLENAME','SHORTVARIABLENAME','METHODARGUMENTCOULDBEFINAL','ATLEASTONECONSTRUCTOR','USEUTILITYCLASS','COMMENTDEFAULTACCESSMODIFIER','DESIGNFOREXTENSION','HIDEUTILITYCLASSCONSTRUCTOR'}
        if rule.split('.')[-1].removesuffix('CHECK') in known:
            return QUALITY
    if coverage_type(scanner, scan_type) == QUALITY:
        return REVIEW
    return SECURITY if scan_type == 'SAST' and 'sarif' not in tool and 'megalinter' not in tool else REVIEW
