// Returns a closure that turns a stored phone number into E.164 (+<country><number>) for tel: links,
// or null when the number cannot be normalised safely. Indian numbers without a country code get +91.
// ponytail: digit-strip heuristic; extensions ("x12") merge into the number. Use libphonenumber if that matters.
return { Object phone ->
    String raw = phone?.toString()?.trim() ?: ''
    String digits = raw.replaceAll(/\D/, '')
    String national
    if (raw.startsWith('+')) national = digits
    else if (digits.startsWith('00')) national = digits.substring(2)
    else if (digits.size() == 10) national = '91' + digits
    else if (digits.size() == 11 && digits.startsWith('0')) national = '91' + digits.substring(1)
    else if (digits.size() == 12 && digits.startsWith('91')) national = digits
    else return null
    return (national ==~ /[1-9]\d{7,14}/) ? '+' + national : null
}
